export interface SetupPolicy {
  iphone: boolean;
  standalone: boolean;
  permission: NotificationPermission;
  ready: boolean;
}

export function canStartPush({
  iphone,
  standalone,
  permission,
  ready,
}: SetupPolicy) {
  return iphone && standalone && ready && permission !== 'denied';
}

export function subscribeFromTap(
  state: SetupPolicy,
  manager: Pick<PushManager, 'subscribe'>,
  key: Uint8Array<ArrayBuffer>,
  existing?: PushSubscription | null,
) {
  if (!canStartPush(state)) return null;
  if (existing) return Promise.resolve(existing);
  return manager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
}
