import {
  pgTable,
  pgEnum,
  integer,
  text,
  boolean,
  date,
  timestamp,
  jsonb,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { BoardState } from "@/lib/board";
import type { FormatPlan } from "@/engine/plan";
import type {
  BracketSlot,
  MatchFormat,
  SetScore,
  SlotSource,
  StageConfig,
  TournamentSettings,
} from "@/engine/types";

const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const stageType = pgEnum("stage_type", ["pool", "swiss", "bracket"]);
export const matchStatus = pgEnum("match_status", ["scheduled", "live", "final"]);
export const seedSource = pgEnum("seed_source", ["auto", "manual"]);

export const tournaments = pgTable("tournaments", {
  id: id(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  venue: text().notNull().default(""),
  startDate: date().notNull(),
  endDate: date().notNull(),
  timezone: text().notNull().default("America/New_York"),
  /** "About Event" text shown on the public site (plain text; URLs become links). */
  about: text().notNull().default(""),
  /** Optional logo image URL for the About Event page. */
  logoUrl: text().notNull().default(""),
  isActive: boolean().notNull().default(false),
  settings: jsonb().$type<TournamentSettings>().notNull(),
  /** Hash of the score-reporting password (lib/password), when one is set. Never sent to the public site. */
  reportPasswordHash: text(),
  /** Bumped when the reporting password changes, so people signed in with the old one are signed out. */
  reportPasswordVersion: integer().notNull().default(0),
  /** The scoring password, encrypted so admins can show it (lib/secretBox). Replaces reportPasswordHash. */
  reportPasswordSealed: text(),
  /** The password match (QR) links ask for when that's on, encrypted the same way. */
  qrPasswordSealed: text(),
  /** Bumped on every write; public pages poll this as an ETag. */
  revision: integer().notNull().default(0),
  createdAt: createdAt(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("tournaments_active").on(t.isActive),
]);

/** Settings for the whole site (one row, id 1). */
export interface SiteSettings {
  /** Expected length of a match when the match doesn't set its own, for time estimates. */
  defaultMatchMinutes: number;
  /** Minutes after which public pages show a stale-data warning. */
  staleAfterMinutes: number;
}
export const DEFAULT_SITE_SETTINGS: SiteSettings = { defaultMatchMinutes: 50, staleAfterMinutes: 3 };

export const siteSettings = pgTable("site_settings", {
  id: integer().primaryKey().default(1),
  settings: jsonb().$type<SiteSettings>().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** A saved Format Builder plan to reuse ("GT Classic"). Courts are stored by position. */
export const formatTemplates = pgTable("format_templates", {
  id: id(),
  name: text().notNull(),
  plan: jsonb().$type<FormatPlan>().notNull(),
  /** Court ids the plan used, in court order when saved; loading maps them by position. */
  courtIds: jsonb().$type<number[]>().notNull().default([]),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const divisions = pgTable(
  "divisions",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Short code shown on chips, e.g. "18 O". Falls back to the name. */
    code: text().notNull().default(""),
    sortOrder: integer().notNull().default(0),
    /** Courts this division usually plays on (pre-checked when generating its schedule). Empty = all. */
    courtIds: jsonb().$type<number[]>().notNull().default([]),
    /** The format builder's plan (draft). */
    formatPlan: jsonb().$type<FormatPlan>(),
    /** The plan as last built into stages and matches. */
    formatBuilt: jsonb().$type<FormatPlan>(),
  },
  (t) => [index().on(t.tournamentId)],
);

export const courts = pgTable(
  "courts",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    name: text().notNull(),
    sortOrder: integer().notNull().default(0),
    /** Live-stream link for this court (optional). */
    streamUrl: text(),
    /** Secret the court's scoreboard device sends with each update (null = no device set up). */
    boardKey: text(),
    /** Live score page from another scoreboard app (e.g. the iPhone "Scoreboard" app's Live Display link). */
    scoreUrl: text(),
    /** The court number its scoreboard unit reports through the USB hub (set by hand; null = not on the hub). */
    hubCourt: integer(),
  },
  (t) => [index().on(t.tournamentId), uniqueIndex("courts_board_key").on(t.boardKey), uniqueIndex("courts_hub_court").on(t.tournamentId, t.hubCourt)],
);

/**
 * Each court's live scoreboard: the console's latest values, which match they belong to, and the
 * sets worked out from the score history. One row per court.
 */
export const courtBoards = pgTable("court_boards", {
  courtId: integer()
    .primaryKey()
    .references(() => courts.id, { onDelete: "cascade" }),
  tournamentId: integer()
    .notNull()
    .references(() => tournaments.id, { onDelete: "cascade" }),
  /** What viewers see: the attached match's current set (left = HOME, right = GUEST) and finished sets. */
  state: jsonb().$type<BoardState>().notNull(),
  /** Last time the court's unit was heard from (score or heartbeat). */
  receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  /** The match the console is scoring. */
  matchId: integer().references(() => matches.id, { onDelete: "set null" }),
  /** The director picked the match by hand; auto-attach leaves it alone until it's final. */
  matchPinned: boolean().notNull().default(false),
  /** Bumped when the unit reboots (its seq numbers start over). */
  boot: integer().notNull().default(0),
  /** Id of the last reboot message applied, so a retried post doesn't bump twice. */
  rebootId: text(),
  /** Raw console values from the latest message. */
  raw: jsonb().$type<{ home: number; away: number; set: number; hs: number; as: number; seq?: number; hbSeq?: number }>(),
  rssi: integer(),
  hops: integer(),
  /** Sets worked out from the score history (see engine/setInference). */
  derived: jsonb().$type<import("@/engine/setInference").Derived>(),
});

/** Score changes from the hub, per court (and the match they were attached to). Pruned after the match is final. */
export const courtScoreEvents = pgTable(
  "court_score_events",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    courtId: integer()
      .notNull()
      .references(() => courts.id, { onDelete: "cascade" }),
    matchId: integer().references(() => matches.id, { onDelete: "set null" }),
    /** "<boot>:s:<seq>" for score messages, "<boot>:h:<seq>" for gaps filled from a heartbeat. Duplicates are ignored. */
    key: text().notNull(),
    home: integer().notNull(),
    away: integer().notNull(),
    set: integer(),
    hs: integer(),
    as: integer(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("court_score_events_key").on(t.courtId, t.key), index().on(t.matchId), index().on(t.tournamentId)],
);

/** Problems with a court's scoring for the director to fix, shown as admin notifications. */
export const courtAlerts = pgTable(
  "court_alerts",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    courtId: integer().references(() => courts.id, { onDelete: "cascade" }),
    matchId: integer().references(() => matches.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    /** Identifies the condition, so it's raised once and cleared when it goes away. */
    key: text().notNull(),
    message: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** The condition went away on its own (or was fixed). */
    resolvedAt: timestamp({ withTimezone: true }),
    /** The director dismissed it. */
    dismissedAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex("court_alerts_key").on(t.tournamentId, t.key), index().on(t.tournamentId)],
);

export const teams = pgTable(
  "teams",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    divisionId: integer()
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    name: text().notNull(),
    club: text().notNull().default(""),
    /** Pre-tournament seed (1 = strongest). Used to snake teams into pools. */
    seed: integer(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tournamentId), index().on(t.divisionId)],
);

export const stages = pgTable(
  "stages",
  {
    id: id(),
    divisionId: integer()
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    type: stageType().notNull(),
    name: text().notNull(),
    sortOrder: integer().notNull().default(0),
    matchFormat: jsonb().$type<MatchFormat>().notNull(),
    config: jsonb().$type<StageConfig>().notNull(),
    /** Scheduled start for this stage's first matches (court queues begin here). */
    startsAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.divisionId)],
);

export const pools = pgTable(
  "pools",
  {
    id: id(),
    stageId: integer()
      .notNull()
      .references(() => stages.id, { onDelete: "cascade" }),
    name: text().notNull(),
    sortOrder: integer().notNull().default(0),
    /** Organizer's manual finishing order (team ids, best first). Overrides computed standings. */
    rankOverride: jsonb().$type<number[]>(),
  },
  (t) => [index().on(t.stageId)],
);

export const poolTeams = pgTable(
  "pool_teams",
  {
    poolId: integer()
      .notNull()
      .references(() => pools.id, { onDelete: "cascade" }),
    teamId: integer()
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    position: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.poolId, t.teamId] }), index().on(t.teamId)],
);

export const bracketSeeds = pgTable(
  "bracket_seeds",
  {
    stageId: integer()
      .notNull()
      .references(() => stages.id, { onDelete: "cascade" }),
    seed: integer().notNull(),
    teamId: integer().references(() => teams.id, { onDelete: "set null" }),
    source: seedSource().notNull().default("auto"),
    /** Where the seed came from, e.g. "1st Pool A". */
    label: text().notNull().default(""),
    /** Why this team got this seed (shown to organizers). */
    note: text().notNull().default(""),
    /** Fixed-slot brackets: the finishing place this line is tied to. Null for ranked seeding. */
    slot: jsonb().$type<BracketSlot>(),
  },
  (t) => [primaryKey({ columns: [t.stageId, t.seed] })],
);

export const matches = pgTable(
  "matches",
  {
    id: id(),
    stageId: integer()
      .notNull()
      .references(() => stages.id, { onDelete: "cascade" }),
    poolId: integer().references(() => pools.id, { onDelete: "cascade" }),
    /** Display number within the tournament, e.g. "M14". */
    number: integer().notNull().default(0),
    round: integer().notNull().default(1),
    /** Position within a bracket round (0-based). */
    bracketPos: integer(),
    /** Expected length in minutes; null = the site default. */
    minutes: integer(),
    /**
     * Which team the scoreboard's HOME score was, per set (true = team A). A set with no entry
     * keeps the previous set's sides; set 1 defaults to HOME = team A. Teams may change ends
     * between sets, and HOME/GUEST follow the end of the court, not the team.
     */
    homeSides: jsonb().$type<boolean[]>().notNull().default([]),
    /** Own format when it differs from the stage's (e.g. Swiss round 3 is one set). */
    matchFormat: jsonb().$type<MatchFormat>(),
    /** Short display name, e.g. "1A", "PI2", "B3". */
    label: text(),
    teamAId: integer().references(() => teams.id, { onDelete: "set null" }),
    teamBId: integer().references(() => teams.id, { onDelete: "set null" }),
    teamASource: jsonb().$type<SlotSource>(),
    teamBSource: jsonb().$type<SlotSource>(),
    workTeamId: integer().references(() => teams.id, { onDelete: "set null" }),
    /** Where the work team comes from (e.g. loser of a feeder match). */
    workSource: jsonb().$type<SlotSource>(),
    courtId: integer().references(() => courts.id, { onDelete: "set null" }),
    /** Order on its court's queue. */
    queueOrder: integer(),
    /** Where the scheduler put this match (court + queue position), kept so hand moves can be reset. */
    // No FK: a second ON DELETE path from courts conflicts with the tournament cascade in Postgres.
    // Deleting a court clears this explicitly (see updateCourts).
    plannedCourtId: integer(),
    plannedQueueOrder: integer(),
    /** Estimated start, recomputed from the court queue after every schedule change. */
    estStart: timestamp({ withTimezone: true }),
    /** Stream link for just this match (overrides the court's). */
    streamUrl: text(),
    /** Organizer-pinned earliest start time. */
    notBefore: timestamp({ withTimezone: true }),
    actualStart: timestamp({ withTimezone: true }),
    actualEnd: timestamp({ withTimezone: true }),
    sets: jsonb().$type<SetScore[]>().notNull().default([]),
    status: matchStatus().notNull().default("scheduled"),
    /** Set when an upstream correction may have invalidated this match. */
    needsReview: boolean().notNull().default(false),
    reviewReason: text(),
    finalizedAt: timestamp({ withTimezone: true }),
    /** Set when a score changes after it was first finalized ("Updated" flag). */
    scoreChangedAt: timestamp({ withTimezone: true }),
    /** Optimistic-concurrency counter for score entry. */
    version: integer().notNull().default(0),
    /** Secret for this match's score-reporting link (/r/<token>), made when links are turned on. */
    reportToken: text().unique(),
    /** Fields an organizer pinned by hand, so automation won't overwrite them. */
    overrides: jsonb().$type<{ teams?: boolean; court?: boolean; time?: boolean; work?: boolean }>()
      .notNull()
      .default({}),
  },
  (t) => [
    index().on(t.stageId),
    index().on(t.poolId),
    index().on(t.courtId),
    index().on(t.teamAId),
    index().on(t.teamBId),
  ],
);

export const scoreAudit = pgTable(
  "score_audit",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    matchId: integer()
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    actor: text().notNull(),
    before: jsonb().$type<{ sets: SetScore[]; status: string }>().notNull(),
    after: jsonb().$type<{ sets: SetScore[]; status: string }>().notNull(),
    reason: text(),
    at: createdAt(),
  },
  (t) => [index().on(t.tournamentId), index().on(t.matchId)],
);

/** Schedule state before each hand edit, so the last edit can be undone. */
export const scheduleSnapshots = pgTable(
  "schedule_snapshots",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    actor: text().notNull(),
    /** What the edit was, e.g. "Moved M31 to Court 2". */
    label: text().notNull(),
    data: jsonb()
      .$type<
        {
          id: number;
          courtId: number | null;
          queueOrder: number | null;
          teamAId: number | null;
          teamBId: number | null;
          workTeamId: number | null;
          notBefore: string | null;
          minutes?: number | null;
          overrides: Record<string, boolean>;
        }[]
      >()
      .notNull(),
    at: createdAt(),
  },
  (t) => [index().on(t.tournamentId)],
);

export type Tournament = typeof tournaments.$inferSelect;
export type Division = typeof divisions.$inferSelect;
export type Court = typeof courts.$inferSelect;
export type Team = typeof teams.$inferSelect;
export type Stage = typeof stages.$inferSelect;
export type Pool = typeof pools.$inferSelect;
export type Match = typeof matches.$inferSelect;
export type ScoreAudit = typeof scoreAudit.$inferSelect;
export type CourtBoard = typeof courtBoards.$inferSelect;

// ---------- accounts ----------

/**
 * owner: site-wide, manages admins. admin: site-wide, runs every tournament. event_admin: runs only
 * the tournaments listed in account_tournaments. scorer: reports scores for one tournament. hub:
 * only runs the scoreboard hub page for one tournament.
 */
export const accountRole = pgEnum("account_role", ["owner", "admin", "event_admin", "scorer", "hub"]);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    /** Sign-in name, stored lower-case. */
    username: text().notNull(),
    /** Display name, shown in the score edit log. */
    name: text().notNull(),
    passwordHash: text().notNull(),
    role: accountRole().notNull(),
    /** A scorer's or hub account's tournament (they belong to exactly one). */
    tournamentId: integer().references(() => tournaments.id, { onDelete: "cascade" }),
    disabled: boolean().notNull().default(false),
    /** Bumped to sign the account out everywhere (password reset, role change, disable). */
    sessionVersion: integer().notNull().default(0),
    lastLoginAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("accounts_username").on(t.username), index().on(t.tournamentId)],
);

/** Which tournaments an event admin runs. */
export const accountTournaments = pgTable(
  "account_tournaments",
  {
    accountId: integer()
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.tournamentId] }), index().on(t.tournamentId)],
);

export const reportStatus = pgEnum("report_status", ["pending", "applied", "rejected"]);

/** A score sent in by a scorer, the reporting password or a match link. */
export const scoreReports = pgTable(
  "score_reports",
  {
    id: id(),
    tournamentId: integer()
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    matchId: integer()
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    sets: jsonb().$type<SetScore[]>().notNull(),
    /** Name the reporter gave (or their account's name). */
    reporter: text().notNull(),
    via: text().$type<"scorer" | "password" | "link">().notNull(),
    accountId: integer().references(() => accounts.id, { onDelete: "set null" }),
    status: reportStatus().notNull().default("pending"),
    /** Admin who approved or rejected it. */
    decidedBy: text(),
    decidedAt: timestamp({ withTimezone: true }),
    at: createdAt(),
  },
  (t) => [index().on(t.tournamentId, t.status), index().on(t.matchId)],
);

/**
 * Which browser has the USB scoreboard hub connected for a tournament. One per tournament: other
 * computers see who has it (and admins can disconnect them) but get the same court details.
 */
export const hubSessions = pgTable("hub_sessions", {
  tournamentId: integer()
    .primaryKey()
    .references(() => tournaments.id, { onDelete: "cascade" }),
  /** Random id of the page that holds the hub; null when nobody does. */
  clientId: text(),
  accountId: integer().references(() => accounts.id, { onDelete: "set null" }),
  name: text().notNull().default(""),
  username: text().notNull().default(""),
  startedAt: timestamp({ withTimezone: true }),
  lastSeenAt: timestamp({ withTimezone: true }),
  /** A page an admin disconnected: it's told so on its next message and stops. */
  kickedClientId: text(),
  kickedBy: text(),
  /** The hub's own status as the holding page last saw it (firmware, uptime, messages). */
  info: jsonb().$type<HubSessionInfo>(),
});

export interface HubSessionInfo {
  fw?: string;
  chan?: number;
  up?: number;
  rx?: number;
  /** When the holding page last sent scores to the server successfully. */
  postedAt?: string | null;
  queued?: number;
}
