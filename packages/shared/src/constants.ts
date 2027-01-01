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
  StartCall: 2,
  JoinCall: 4,
  IgnoreLobby: 8,
  PublishAudio: 16,
  PublishVideo: 32,
  PublishScreen: 64,
  Chat: 128,
  React: 256,
} as const

export const SessionState = { Inactive: 0, Active: 1 } as const

/** Share type of a file shared into a Talk conversation (OCP\Share\IShare::TYPE_ROOM). */
export const SHARE_TYPE_ROOM = 10

export const MODERATOR_TYPES: readonly number[] = [
  ParticipantType.Owner,
  ParticipantType.Moderator,
  ParticipantType.GuestModerator,
]
