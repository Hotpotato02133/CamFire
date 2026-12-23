import { mutation, query } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { WEAPON_MAP, type WeaponId } from '../src/lib/weapons';

const CENTER_MULTIPLIER = 1.25;

const RECALIBRATE_COOLDOWN_MS = 15_000;

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return out;
}

export const getRoomState = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const code = args.code.trim().toUpperCase();
    const room = await ctx.db
      .query('rooms')
      .withIndex('by_code', (q) => q.eq('code', code))
      .first();

    if (!room) return null;

    const players = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room', (q) => q.eq('roomId', room._id))
      .collect();

    const recentEvents = await ctx.db
      .query('matchEvents')
      .withIndex('by_room_time', (q) => q.eq('roomId', room._id))
      .order('desc')
      .take(25);

    return {
      room,
      players: players.sort((a, b) => a.joinedAt - b.joinedAt),
      events: recentEvents.reverse(),
    };
  },
});

export const createRoom = mutation({
  args: {
    hostId: v.string(),
    callsign: v.string(),
    weaponId: v.string(),
    mode: v.union(v.literal('skirmish'), v.literal('quickdraw'), v.literal('ffa')),
  },
  handler: async (ctx, args) => {
    let code = makeCode(4);
    for (let i = 0; i < 6; i++) {
      const existing = await ctx.db
        .query('rooms')
        .withIndex('by_code', (q) => q.eq('code', code))
        .first();
      if (!existing) break;
      code = makeCode(4);
    }

    const now = Date.now();
    const roomId = await ctx.db.insert('rooms', {
      code,
      hostId: args.hostId,
      status: 'lobby',
      mode: args.mode,
      maxPlayers: 6,
      createdAt: now,
    });

    await ctx.db.insert('roomPlayers', {
      roomId,
      userId: args.hostId,
      callsign: args.callsign.trim().slice(0, 16) || 'OPERATOR',
      weaponId: args.weaponId,
      hp: 100,
      kills: 0,
      deaths: 0,
      isInCover: false,
      isAlive: true,
      yawDeg: 0,
      pitchDeg: 0,
      yawOffsetDeg: 0,
      joinedAt: now,
      lastSeenAt: now,
    });

    return { roomId, code };
  },
});

export const joinRoom = mutation({
  args: {
    userId: v.string(),
    code: v.string(),
    callsign: v.string(),
    weaponId: v.string(),
  },
  handler: async (ctx, args) => {
    const code = args.code.trim().toUpperCase();
    const room = await ctx.db
      .query('rooms')
      .withIndex('by_code', (q) => q.eq('code', code))
      .first();

    if (!room) throw new Error(`Room "${code}" not found.`);
    if (room.status === 'ended') throw new Error('This match has already ended.');

    const existing = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', room._id).eq('userId', args.userId))
      .first();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        callsign: args.callsign.trim().slice(0, 16) || existing.callsign,
        weaponId: args.weaponId,
        lastSeenAt: now,
      });
    } else {
      const players = await ctx.db
        .query('roomPlayers')
        .withIndex('by_room', (q) => q.eq('roomId', room._id))
        .collect();
      if (players.length >= room.maxPlayers) {
        throw new Error('Room is full.');
      }

      await ctx.db.insert('roomPlayers', {
        roomId: room._id,
        userId: args.userId,
        callsign: args.callsign.trim().slice(0, 16) || 'OPERATOR',
        weaponId: args.weaponId,
        hp: 100,
        kills: 0,
        deaths: 0,
        isInCover: false,
        isAlive: true,
        yawDeg: 0,
        pitchDeg: 0,
        yawOffsetDeg: 0,
        joinedAt: now,
        lastSeenAt: now,
      });
    }

    return { roomId: room._id, code: room.code };
  },
});

export const startMatch = mutation({
  args: { roomId: v.id('rooms'), actorId: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error('Room not found.');
    if (room.hostId !== args.actorId) throw new Error('Only host can start the match.');

    await ctx.db.patch(args.roomId, { status: 'active' });
    await ctx.db.insert('matchEvents', {
      roomId: args.roomId,
      type: 'start',
      actorId: args.actorId,
      createdAt: Date.now(),
    });
  },
});

export const kickPlayer = mutation({
  args: { roomId: v.id('rooms'), actorId: v.string(), targetId: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return;
    if (room.hostId !== args.actorId) throw new Error('Only host can kick players.');

    const target = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.targetId))
      .first();

    if (target) {
      await ctx.db.delete(target._id);
      await ctx.db.insert('matchEvents', {
        roomId: args.roomId,
        type: 'kick',
        actorId: args.actorId,
        targetId: args.targetId,
        createdAt: Date.now(),
      });
    }
  },
});

export const updatePlayerState = mutation({
  args: {
    roomId: v.id('rooms'),
    userId: v.string(),
    weaponId: v.string(),
    yawDeg: v.number(),
    pitchDeg: v.number(),
    isInCover: v.boolean(),
    // Accepted from older app builds but ignored: HP and life are server-authoritative,
    // otherwise a client's periodic heartbeat would undo the damage it just took.
    hp: v.optional(v.number()),
    isAlive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const player = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.userId))
      .first();
    if (!player) return;

    await ctx.db.patch('roomPlayers', player._id, {
      weaponId: args.weaponId,
      yawDeg: args.yawDeg,
      pitchDeg: args.pitchDeg,
      isInCover: args.isInCover,
      lastSeenAt: Date.now(),
    });
  },
});

/**
 * Resolves one shot. The shooter's client picks the opponent under its crosshair
 * (targetId + zone); the server checks that both players are alive and that the
 * target is not in cover, then applies the weapon's damage in the same transaction.
 */
export const fireShot = mutation({
  args: {
    roomId: v.id('rooms'),
    shotId: v.string(),
    actorId: v.string(),
    weaponId: v.string(),
    yawDeg: v.number(),
    pitchDeg: v.number(),
    targetId: v.optional(v.string()),
    zone: v.optional(v.union(v.literal('center'), v.literal('body'))),
  },
  handler: async (ctx, args) => {
    const miss = { outcome: 'miss' as const };
    if (!args.targetId || args.targetId === args.actorId) return miss;

    const room = await ctx.db.get('rooms', args.roomId);
    if (!room || room.status === 'ended') return miss;

    const weapon = WEAPON_MAP[args.weaponId as WeaponId];
    if (!weapon) return miss;

    const shooter = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.actorId))
      .first();
    if (!shooter || !shooter.isAlive) return miss;

    const target = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.targetId!))
      .first();
    if (!target || !target.isAlive) return miss;

    const now = Date.now();
    const zone = args.zone ?? 'body';

    if (target.isInCover) {
      await ctx.db.insert('matchEvents', {
        roomId: args.roomId,
        type: 'hit_blocked',
        shotId: args.shotId,
        actorId: args.actorId,
        targetId: target.userId,
        weaponId: weapon.id,
        damage: 0,
        nextHp: target.hp,
        isKill: false,
        zone,
        createdAt: now,
      });
      return { outcome: 'blocked' as const, targetId: target.userId };
    }

    const damage = zone === 'center' ? Math.round(weapon.damage * CENTER_MULTIPLIER) : weapon.damage;
    const nextHp = Math.max(0, target.hp - damage);
    const isKill = nextHp === 0;

    await ctx.db.patch('roomPlayers', target._id, {
      hp: nextHp,
      isAlive: !isKill,
      isInCover: false,
      deaths: isKill ? target.deaths + 1 : target.deaths,
    });
    if (isKill) {
      await ctx.db.patch('roomPlayers', shooter._id, { kills: shooter.kills + 1 });
    }

    await ctx.db.insert('matchEvents', {
      roomId: args.roomId,
      type: 'hit_confirm',
      shotId: args.shotId,
      actorId: args.actorId,
      targetId: target.userId,
      weaponId: weapon.id,
      damage,
      nextHp,
      isKill,
      zone,
      createdAt: now,
    });

    return { outcome: 'hit' as const, targetId: target.userId, damage, nextHp, isKill, zone };
  },
});

export const respawnPlayer = mutation({
  args: { roomId: v.id('rooms'), userId: v.string() },
  handler: async (ctx, args) => {
    const player = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.userId))
      .first();
    // Respawning refills HP, so only a player the server has eliminated may do it
    if (!player || player.isAlive) return;
    await ctx.db.patch('roomPlayers', player._id, {
      hp: 100,
      isAlive: true,
      isInCover: false,
      lastSeenAt: Date.now(),
    });
    await ctx.db.insert('matchEvents', {
      roomId: args.roomId,
      type: 'respawn',
      actorId: args.userId,
      nextHp: 100,
      createdAt: Date.now(),
    });
  },
});

export const leaveRoom = mutation({
  args: { roomId: v.id('rooms'), userId: v.string() },
  handler: async (ctx, args) => {
    const player = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.userId))
      .first();
    if (player) {
      await ctx.db.delete(player._id);
    }
  },
});

export const setPlayerCalibration = mutation({
  args: {
    roomId: v.id('rooms'),
    userId: v.string(),
    yawOffsetDeg: v.number(),
  },
  handler: async (ctx, args) => {
    const player = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.userId))
      .first();
    if (!player) return;

    await ctx.db.patch(player._id, {
      yawOffsetDeg: args.yawOffsetDeg,
      lastSeenAt: Date.now(),
    });
  },
});

export const requestRecalibrate = mutation({
  args: { roomId: v.id('rooms'), actorId: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) throw new Error('Room not found.');
    if (room.hostId !== args.actorId) throw new ConvexError('Only the host can request recalibration.');
    if (room.status === 'ended') throw new ConvexError('Match has ended.');

    const now = Date.now();
    const recentEvents = await ctx.db
      .query('matchEvents')
      .withIndex('by_room_time', (q) =>
        q.eq('roomId', args.roomId).gte('createdAt', now - RECALIBRATE_COOLDOWN_MS),
      )
      .collect();
    if (recentEvents.some((ev) => ev.type === 'recalibrate')) {
      throw new ConvexError('Recalibration was just requested. Wait a few seconds.');
    }

    await ctx.db.insert('matchEvents', {
      roomId: args.roomId,
      type: 'recalibrate',
      actorId: args.actorId,
      createdAt: Date.now(),
    });
  },
});
