/** Browser notifications are not ported yet. */
export const sendNotification = (_options: unknown) => {}
export const isPermissionGranted = async () => false
export const requestPermission = async () => 'denied' as const
