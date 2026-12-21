import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  rooms: defineTable({
    code: v.string(),
    hostId: v.string(),
    status: v.union(v.literal('lobby'), v.literal('active'), v.literal('ended')),
    mode: v.union(v.literal('skirmish'), v.literal('quickdraw'), v.literal('ffa')),
    maxPlayers: v.number(),
    createdAt: v.number(),
  }).index('by_code', ['code']),

  roomPlayers: defineTable({
    roomId: v.id('rooms'),
    userId: v.string(),
    callsign: v.string(),
    weaponId: v.string(),
    hp: v.number(),
    kills: v.number(),
    deaths: v.number(),
    isInCover: v.boolean(),
    isAlive: v.boolean(),
    yawDeg: v.number(),
    pitchDeg: v.number(),
    yawOffsetDeg: v.number(),
    joinedAt: v.number(),
    lastSeenAt: v.number(),
  })
    .index('by_room', ['roomId'])
    .index('by_room_user', ['roomId', 'userId']),

  matchEvents: defineTable({
    roomId: v.id('rooms'),
    type: v.union(
      v.literal('fire'),
      v.literal('hit_confirm'),
      v.literal('hit_blocked'),
      v.literal('reload'),
      v.literal('respawn'),
      v.literal('kick'),
      v.literal('start'),
      v.literal('end'),
      v.literal('recalibrate'),
    ),
    shotId: v.optional(v.string()),
    actorId: v.string(),
    targetId: v.optional(v.string()),
    weaponId: v.optional(v.string()),
    yawDeg: v.optional(v.number()),
    pitchDeg: v.optional(v.number()),
    damage: v.optional(v.number()),
    nextHp: v.optional(v.number()),
    isKill: v.optional(v.boolean()),
    zone: v.optional(v.union(v.literal('center'), v.literal('body'))),
    createdAt: v.number(),
  }).index('by_room_time', ['roomId', 'createdAt']),

  matchSummaries: defineTable({
    roomId: v.id('rooms'),
    winnerId: v.optional(v.string()),
    durationSec: v.number(),
    endedAt: v.number(),
  }).index('by_room', ['roomId']),
});
