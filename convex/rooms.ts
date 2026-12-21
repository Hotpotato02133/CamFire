import { mutation, query } from './_generated/server';
import { ConvexError, v } from 'convex/values';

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
    hp: v.number(),
    isAlive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const player = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.userId))
      .first();
    if (!player) return;

    await ctx.db.patch(player._id, {
      weaponId: args.weaponId,
      yawDeg: args.yawDeg,
      pitchDeg: args.pitchDeg,
      isInCover: args.isInCover,
      hp: Math.max(0, Math.min(100, args.hp)),
      isAlive: args.isAlive,
      lastSeenAt: Date.now(),
    });
  },
});

export const fireShot = mutation({
  args: {
    roomId: v.id('rooms'),
    shotId: v.string(),
    actorId: v.string(),
    weaponId: v.string(),
    yawDeg: v.number(),
    pitchDeg: v.number(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert('matchEvents', {
      roomId: args.roomId,
      type: 'fire',
      shotId: args.shotId,
      actorId: args.actorId,
      weaponId: args.weaponId,
      yawDeg: args.yawDeg,
      pitchDeg: args.pitchDeg,
      createdAt: Date.now(),
    });
  },
});

export const recordHit = mutation({
  args: {
    roomId: v.id('rooms'),
    shotId: v.string(),
    shooterId: v.string(),
    targetId: v.string(),
    blocked: v.boolean(),
    damage: v.number(),
    nextHp: v.number(),
    isKill: v.boolean(),
    zone: v.optional(v.union(v.literal('center'), v.literal('body'))),
  },
  handler: async (ctx, args) => {
    const clampedHp = Math.max(0, Math.min(100, args.nextHp));

    await ctx.db.insert('matchEvents', {
      roomId: args.roomId,
      type: args.blocked ? 'hit_blocked' : 'hit_confirm',
      shotId: args.shotId,
      actorId: args.shooterId,
      targetId: args.targetId,
      damage: args.blocked ? 0 : args.damage,
      nextHp: clampedHp,
      isKill: args.blocked ? false : args.isKill,
      zone: args.zone,
      createdAt: Date.now(),
    });

    if (args.blocked) return;

    const target = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.targetId))
      .first();
    if (target) {
      await ctx.db.patch(target._id, {
        hp: clampedHp,
        isAlive: !args.isKill,
        deaths: args.isKill ? target.deaths + 1 : target.deaths,
        lastSeenAt: Date.now(),
      });
    }

    if (args.isKill) {
      const shooter = await ctx.db
        .query('roomPlayers')
        .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.shooterId))
        .first();
      if (shooter) {
        await ctx.db.patch(shooter._id, {
          kills: shooter.kills + 1,
          lastSeenAt: Date.now(),
        });
      }
    }
  },
});

export const respawnPlayer = mutation({
  args: { roomId: v.id('rooms'), userId: v.string() },
  handler: async (ctx, args) => {
    const player = await ctx.db
      .query('roomPlayers')
      .withIndex('by_room_user', (q) => q.eq('roomId', args.roomId).eq('userId', args.userId))
      .first();
    if (player) {
      await ctx.db.patch(player._id, {
        hp: 100,
        isAlive: true,
        isInCover: false,
        lastSeenAt: Date.now(),
      });
    }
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
