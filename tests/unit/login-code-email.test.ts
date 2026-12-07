import { load } from 'cheerio';
import nodemailer from 'nodemailer';
import { expect, test, vi } from 'vitest';
import { renderLoginCodeEmail } from '../../src/modules/auth/login-code-email';
import { createSmtpTransport } from '../../src/modules/auth/smtp';

const otp = '019247';
const appOrigin = 'https://staging.example.test:8443';

test('delivers the Arabic code as one LTR string and on its own text line', () => {
  const { subject, text, html } = renderLoginCodeEmail(otp, appOrigin);
  const $ = load(html);
  expect(subject).toBe('رمز دخول روزنامة الأنظمة السعودية');
  expect($('html').attr('lang')).toBe('ar');
  expect($('html').attr('dir')).toBe('rtl');
  expect($('[lang="ar"][dir="rtl"] table').length).toBeGreaterThan(0);
  expect($('code[dir="ltr"]').html()).toBe(otp);
  expect(html.split(otp)).toHaveLength(2);
  expect(text.split('\n').filter((line) => line === otp)).toHaveLength(1);
  for (const body of [text, $('body').text()]) {
    expect(body).toContain('10 دقائق');
    expect(body).toContain('فتجاهل هذه الرسالة');
    expect(body).toContain('عبر الهاتف');
  }
  const preheader = $('.preheader');
  expect(preheader.text()).toContain('تسجيل الدخول');
  expect(preheader.text()).not.toContain(otp);
  expect(preheader.attr('style')).toContain('display:none');
  expect(preheader.attr('aria-hidden')).toBe('true');
});

test('escapes all HTML metacharacters in the interpolated code', () => {
  const input = `<b>&"'</b>`;
  const $ = load(renderLoginCodeEmail(input, appOrigin).html);
  const code = $('code');
  expect(code.text()).toBe(input);
  expect(code.children()).toHaveLength(0);
  expect(renderLoginCodeEmail(input, appOrigin).html).toContain(
    '&lt;b&gt;&amp;&quot;&#39;&lt;/b&gt;',
  );
});

test('keeps the brand, code, expiry, and security note styled without head CSS', () => {
  const { html } = renderLoginCodeEmail(otp, appOrigin);
  expect(html).toContain('<!--[if mso]>');
  expect(html).not.toContain('prefers-color-scheme');
  expect(html).toContain('name="color-scheme" content="dark"');

  const $ = load(html);
  $('style, img').remove();
  const header = $('.mail-masthead');
  expect(header.attr('bgcolor')).toBe('#101c18');
  expect(header.text()).toContain('روزنامة الأنظمة السعودية');
  expect(header.find('.mail-wordmark').attr('style')).toContain(
    'color:#e4eee9',
  );
  expect($('.mail-rule').attr('bgcolor')).toBe('#4cb383');

  const code = $('.code-panel code[dir="ltr"]');
  expect(code.text()).toBe(otp);
  expect(code.attr('style')).toContain('font-variant-numeric:tabular-nums');
  expect(code.attr('style')).toContain('color:#4cb383');
  expect(code.attr('style')).toContain("'SF Pro Display'");
  expect(code.attr('style')).not.toMatch(/courier|monospace/i);
  expect($('.code-expiry').text()).toContain('10 دقائق');
  expect($('.mail-security [aria-hidden="true"]')).toHaveLength(1);
  expect($('.mail-security').text()).toContain('فتجاهل هذه الرسالة');
  expect($('.mail-footer').text()).toContain('روزنامة الأنظمة السعودية');
});

test('uses the app origin for the only image and link, and stays below 100 KB', () => {
  const { html, text } = renderLoginCodeEmail(otp, appOrigin);
  const $ = load(html);
  expect($('img').attr('alt')).toBe('روزنامة الأنظمة السعودية');
  expect($('img').attr('width')).toBe('216');
  expect($('img').attr('height')).toBe('48');
  expect($('[src], [srcset], [background], [href]').get()).toHaveLength(2);
  expect($('img').attr('src')).toBe(
    `${appOrigin}/brand/roznama-wordmark-horizontal@2x.png?v=t011`,
  );
  expect($('a').attr('href')).toBe(appOrigin);
  expect($('a').text()).toBe('staging.example.test:8443');
  expect(text.split('\n').at(-1)).toBe(appOrigin);
  expect(html + text).not.toContain('roznamaksa.com');
  expect(html + text).not.toContain('roznama.bandai.sa');
  expect($('script, iframe, link, object, embed')).toHaveLength(0);
  expect(html).not.toMatch(/@import|url\s*\(|\son\w+=/i);
  expect(Buffer.byteLength(html + text)).toBeLessThan(100_000);
});

test('sends multipart alternatives through the existing SMTP envelope', async () => {
  const relay = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });
  const createRelay = vi.spyOn(nodemailer, 'createTransport');
  const send = vi.spyOn(relay, 'sendMail');
  createRelay.mockReturnValue(relay);
  try {
    await createSmtpTransport(
      {
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '465',
        SMTP_USER: 'fixture',
        SMTP_PASSWORD: 'fixture',
        SMTP_FROM: 'Roznama <no-reply@example.test>',
        BETTER_AUTH_SECRET: 'fixture',
      },
      appOrigin,
    )({ email: 'reader@example.test', otp });
    expect(send).toHaveBeenCalledExactlyOnceWith({
      from: { name: 'Roznama', address: 'no-reply@example.test' },
      to: 'reader@example.test',
      ...renderLoginCodeEmail(otp, appOrigin),
    });
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      text: expect.stringContaining(appOrigin),
      html: expect.stringContaining(`${appOrigin}/brand/`),
    });
    const result = await send.mock.results[0]?.value;
    const wire = String(result.message);
    expect(wire).toContain('Content-Type: multipart/alternative');
    expect(wire).toContain('Content-Type: text/plain; charset=utf-8');
    expect(wire).toContain('Content-Type: text/html; charset=utf-8');
    expect(Buffer.byteLength(wire)).toBeLessThan(100_000);
    expect(wire.replace(/=\r\n/g, '')).toContain(`>${otp}</code>`);
  } finally {
    createRelay.mockRestore();
  }
});
