/** Values documented in docs/constants.md of nextcloud/spreed v24. */
export const RoomType = {
  OneToOne: 1,
  Group: 2,
  Public: 3,
  Changelog: 4,
  FormerOneToOne: 5,
  NoteToSelf: 6,
} as const

export const CallFlag = { Disconnected: 0, InCall: 1, WithAudio: 2, WithVideo: 4, WithPhone: 8 } as const

export const NotificationLevel = { Default: 0, Always: 1, Mention: 2, Never: 3 } as const

export const ParticipantType = {
  Owner: 1,
  Moderator: 2,
  User: 3,
  Guest: 4,
  UserSelfJoined: 5,
  GuestModerator: 6,
} as const

export const Permission = {
  /** Has to be set with every own choice, otherwise "nothing" would mean "as usual". */
  Custom: 1,
  StartCall: 2,
  JoinCall: 4,
  IgnoreLobby: 8,
  PublishAudio: 16,
  PublishVideo: 32,
  PublishScreen: 64,
  Chat: 128,
  React: 256,
} as const

/** Kinds of people and groups that the search of Nextcloud knows (OCP\Share\IShare::TYPE_*). */
export const ShareType = { User: 0, Group: 1, Email: 4, Team: 7 } as const

export const Listable = { None: 0, Users: 1, Everyone: 2 } as const

export const Recording = {
  Off: 0,
  Video: 1,
  Audio: 2,
  StartingVideo: 3,
  StartingAudio: 4,
  Failed: 5,
} as const

export const SessionState = { Inactive: 0, Active: 1 } as const

/** Share type of a file shared into a Talk conversation (OCP\Share\IShare::TYPE_ROOM). */
export const SHARE_TYPE_ROOM = 10

export const MODERATOR_TYPES: readonly number[] = [
  ParticipantType.Owner,
  ParticipantType.Moderator,
  ParticipantType.GuestModerator,
]
