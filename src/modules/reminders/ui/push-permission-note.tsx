import { isAppleMobile } from '../../pwa/platform';
import { notificationCopy } from '../copy';
import type { PushAccess } from './use-push-setup';

function permissionHelp() {
  const { userAgent } = navigator;
  if (isAppleMobile(navigator)) return notificationCopy.permissionHelp.ios;
  if (/\bAndroid\b/u.test(userAgent))
    return notificationCopy.permissionHelp.android;
  if (/\bVersion\/.*\bSafari\//u.test(userAgent))
    return notificationCopy.permissionHelp.safari;
  return notificationCopy.permissionHelp.desktop;
}

export function PushPermissionNote({
  access,
  prepared,
}: {
  access: PushAccess;
  prepared: boolean;
}) {
  if (access === 'needs-install') {
    return <p className="onboarding-note">{notificationCopy.needsInstall}</p>;
  }
  if (access === 'denied') {
    return (
      <div role="status">
        <p className="onboarding-note">{notificationCopy.denied}</p>
        <p className="onboarding-note">{permissionHelp()}</p>
      </div>
    );
  }
  if (access === 'default' && prepared) {
    return <p className="onboarding-note">{notificationCopy.beforePrompt}</p>;
  }
  return null;
}
