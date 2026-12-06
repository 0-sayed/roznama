const calendar = self.location.origin + '/calendar';
const eventPath =
  /^\/calendar\/events\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}%3a(?:publication|effective|consultation_open|consultation_close)$/iu;

function safeNavigate(input) {
  if (typeof input !== 'string') return calendar;
  try {
    const url = new URL(input);
    if (
      url.origin === self.location.origin &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.pathname === '/calendar' || eventPath.test(url.pathname))
    )
      return url.href;
  } catch {
    return calendar;
  }
  return calendar;
}

self.addEventListener('push', (event) => {
  if (event.notification) return;
  let record;
  try {
    const payload = event.data?.json();
    if (payload?.web_push === 8030) record = payload.notification;
  } catch {
    record = undefined;
  }
  const navigate = safeNavigate(record?.navigate);
  const custom =
    typeof record?.title === 'string' &&
    (navigate !== calendar || record?.navigate === calendar);
  event.waitUntil(
    self.registration.showNotification(
      custom ? record.title : 'روزنامة الأنظمة السعودية',
      {
        body:
          custom && typeof record.body === 'string'
            ? record.body
            : 'افتح روزنامتي',
        tag: custom && typeof record.tag === 'string' ? record.tag : undefined,
        lang: 'ar',
        dir: 'rtl',
        icon: '/icons/roznama-192.png?v=t011',
        data: { navigate },
      },
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  const navigate = safeNavigate(
    event.notification.data?.navigate ?? event.notification.navigate,
  );
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const match = windows.find((client) => client.url === navigate);
      if (match) return match.focus();
      return self.clients.openWindow(navigate);
    })(),
  );
});
