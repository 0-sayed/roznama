export interface SetupPolicy {
  ios: boolean;
  supported: boolean;
  standalone: boolean;
  permission: NotificationPermission;
  ready: boolean;
}

export function canStartPush({
  ios,
  supported,
  standalone,
  permission,
  ready,
}: SetupPolicy) {
  return supported && (!ios || standalone) && ready && permission !== 'denied';
}

export function matchesApplicationKey(
  key: Uint8Array,
  installed: ArrayBuffer | null,
) {
  if (installed?.byteLength !== key.length) return false;
  return new Uint8Array(installed).every((byte, index) => byte === key[index]);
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
