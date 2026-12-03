import { expect, it } from 'vitest';
import deck from '../../planning/context/design/copy-deck.json';
import { landingCopy } from '../../src/modules/landing/copy';

it('matches the approved landing copy and keeps the D11 hint in the FAQ', () => {
  expect(landingCopy).toEqual(deck.landing);
  expect(landingCopy).toMatchObject({
    preview: {
      title: 'مثال من الروزنامة',
      label: 'مثال',
      titles: {
        effective: 'تعديل لائحة تنظيمية',
        closing: 'مشروع لائحة لحماية المستهلك',
        reminder: 'باقي 3 أيام على نهاية الاستطلاع',
      },
    },
    channels: {
      title: 'كيف توصلك المواعيد؟',
      items: {
        email: {
          title: deck.shared.channels.email,
          body: 'توصلك التذكيرات على بريدك قبل الموعد بالمدة اللي اخترتها.',
        },
        push: {
          title: deck.shared.channels.push,
          body: 'توصلك التذكيرات بإشعارات على الآيفون بعد تفعيلها.',
        },
        feed: {
          title: 'تقويم Apple وGoogle',
          body: 'من الإعدادات، أضف الاشتراك لتقويم Apple أو انسخ رابطه لتقويم Google.',
        },
      },
    },
    faq: {
      install: {
        question: 'كيف أفعّل إشعارات الآيفون؟',
        hint: 'على الآيفون: افتح الرابط في Safari، ثم أضفه للشاشة الرئيسية عشان توصلك الإشعارات.',
        steps:
          'اضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية». افتح الروزنامة من الشاشة الرئيسية، ثم اسمح بالإشعارات.',
      },
    },
    closing: { title: 'خلّ المواعيد اللي تهمّك في روزنامتك.' },
  });
  expect(landingCopy.hero).toMatchObject({
    brand: deck.home.brand,
    title: deck.home.title,
    lead: 'مواعيد النفاذ ونهاية الاستطلاعات، بالهجري والميلادي.',
    start: deck.home.start,
    footer: deck.home.footer,
  });
  expect(landingCopy).not.toHaveProperty('install');
  expect(landingCopy.channels).not.toHaveProperty('body');
});
