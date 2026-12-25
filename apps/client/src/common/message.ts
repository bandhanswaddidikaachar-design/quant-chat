import { MsgEnum } from '@/enums'

// Reply preview labels shown for non-text messages
export const MSG_REPLY_TEXT_MAP: Record<number, string> = {
  [MsgEnum.UNKNOWN]: '[Unknown]',
  [MsgEnum.RECALL]: '[Message recalled]',
  [MsgEnum.IMAGE]: '[Image]',
  [MsgEnum.FILE]: '[File]',
  [MsgEnum.VOICE]: '[Voice]',
  [MsgEnum.VIDEO]: '[Video]',
  [MsgEnum.EMOJI]: '[Animated sticker]',
  [MsgEnum.MERGE]: '[Chat history]',
  [MsgEnum.NOTICE]: '[Notice]',
  [MsgEnum.VIDEO_CALL]: '[Video call]',
  [MsgEnum.AUDIO_CALL]: '[Voice call]',
  [MsgEnum.BOT]: '[Assistant]',
  [MsgEnum.LOCATION]: '[Location]'
}
