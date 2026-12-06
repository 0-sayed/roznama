import { brandAssetUrl } from '../brand/asset-url';

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderLoginCodeEmail(otp: string, appOrigin: string) {
  const origin = new URL(appOrigin);
  const logoUrl = new URL(
    brandAssetUrl('/brand/roznama-wordmark-horizontal@2x.png'),
    origin,
  );
  const subject = 'رمز دخول روزنامة الأنظمة السعودية';
  const preheaderPadding = '\u00a0\u200c'.repeat(32);
  const arabicFont =
    "'SF Arabic','Geeza Pro','Segoe UI',Tahoma,Arial,sans-serif";
  const codeFont =
    "'SF Pro Display',-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
  const text = `أدخل هذا الرمز في صفحة تسجيل الدخول إلى روزنامة الأنظمة السعودية:

${otp}

ينتهي الرمز بعد 10 دقائق.

إذا لم تطلب هذا الرمز، فتجاهل هذه الرسالة.
لن نطلب منك رمز الدخول عبر الهاتف.

${origin.origin}`;

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta name="supported-color-schemes" content="dark">
    <meta name="format-detection" content="telephone=no">
    <title>رمز دخول روزنامة الأنظمة السعودية</title>
    <style>
      :root { color-scheme: dark; }
      @media screen and (min-width: 520px) {
        .mail-inset { padding-left: 32px !important; padding-right: 32px !important; }
        .mail-code { font-size: 48px !important; line-height: 66px !important; }
      }
    </style>
  </head>
  <body class="mail-background" style="margin:0;padding:0;background-color:#0a1411;">
    <div class="preheader" aria-hidden="true" style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;mso-hide:all;">رمز من ستة أرقام لتسجيل الدخول، صالح لمدة 10 دقائق.${escapeHtml(preheaderPadding)}</div>
    <table role="presentation" lang="ar" dir="rtl" class="mail-background" width="100%" bgcolor="#0a1411" cellspacing="0" cellpadding="0" border="0" style="width:100%;background-color:#0a1411;font-family:${arabicFont};">
      <tr>
        <td align="center" style="padding:32px 12px 24px;">
          <!--[if mso]>
          <table role="presentation" dir="rtl" width="544" cellspacing="0" cellpadding="0" border="0"><tr><td>
          <![endif]-->
          <table role="presentation" dir="rtl" class="mail-card" width="100%" bgcolor="#162721" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:544px;background-color:#162721;border:1px solid #26392f;border-radius:20px;">
            <tr>
              <td align="center" class="mail-masthead mail-inset" bgcolor="#101c18" style="padding:16px 24px;background-color:#101c18;border-radius:19px 19px 0 0;">
                <img src="${escapeHtml(logoUrl.href)}" width="216" height="48" alt="روزنامة الأنظمة السعودية" style="display:block;width:216px;height:48px;margin:auto;color:#e4eee9;font-size:16px;">
                <p class="mail-wordmark" style="margin:4px 0 0;color:#e4eee9;font-size:14px;line-height:22px;">روزنامة الأنظمة السعودية</p>
              </td>
            </tr>
            <tr><td class="mail-rule" height="1" bgcolor="#4cb383" style="height:1px;background-color:#4cb383;font-size:1px;line-height:1px;mso-line-height-rule:exactly;">&nbsp;</td></tr>
            <tr>
              <td align="right" class="mail-inset" style="padding:28px 24px 22px;">
                <h1 class="mail-title" style="margin:0 0 6px;color:#e4eee9;font-size:30px;line-height:42px;font-weight:700;">رمز تسجيل الدخول</h1>
                <p class="mail-ink" style="margin:0;color:#e4eee9;font-size:16px;line-height:27px;">أدخل الرمز التالي في صفحة تسجيل الدخول.</p>
              </td>
            </tr>
            <tr>
              <td class="mail-inset" style="padding:0 24px;">
                <table role="presentation" dir="rtl" class="code-panel" width="100%" bgcolor="#101c18" cellspacing="0" cellpadding="0" border="0" style="width:100%;background-color:#101c18;border:1px solid #26392f;border-radius:14px;">
                  <tr>
                    <td dir="ltr" align="center" style="padding:21px 2px;">
                      <code dir="ltr" class="mail-code" style="display:inline-block;padding-left:0.28em;white-space:nowrap;unicode-bidi:isolate;color:#4cb383;font-family:${codeFont};font-size:44px;font-weight:650;line-height:60px;mso-line-height-rule:exactly;letter-spacing:0.28em;font-variant-numeric:tabular-nums;">${escapeHtml(otp)}</code>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:12px 24px 0;">
                <table role="presentation" align="center" dir="rtl" cellspacing="0" cellpadding="0" border="0">
                  <tr><td class="code-expiry" bgcolor="#1b3a2d" style="padding:3px 12px;background-color:#1b3a2d;border-radius:20px;color:#bfe3cf;font-size:13px;line-height:21px;">ينتهي الرمز بعد 10 دقائق</td></tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="mail-inset" style="padding:23px 24px 25px;">
                <table role="presentation" width="100%" dir="rtl" class="mail-security" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid #26392f;">
                  <tr>
                    <td valign="middle" width="34" style="padding:15px 0 0 11px;">
                      <div aria-hidden="true" class="mail-lock" style="width:32px;height:32px;background-color:#1b3a2d;border-radius:8px;padding:1px;text-align:center;font-size:1px;line-height:1px;">
                        <span class="lock-part" style="display:block;width:6px;height:5px;margin:7px auto 0;border:1px solid #9db3a9;border-bottom:0;border-radius:5px 5px 0 0;">&nbsp;</span>
                        <span class="lock-part" style="display:block;width:11px;height:8px;margin:0 auto;border:1px solid #9db3a9;border-radius:2px;">&nbsp;</span>
                      </div>
                    </td>
                    <td align="right" class="mail-muted" style="padding-top:15px;color:#9db3a9;font-size:14px;line-height:24px;">
                      <p style="margin:0;">إذا لم تطلب هذا الرمز، فتجاهل هذه الرسالة.</p>
                      <p style="margin:0;">لن نطلب منك رمز الدخول عبر الهاتف.</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          <!--[if mso]></td></tr></table><![endif]-->
          <table role="presentation" dir="rtl" align="center" class="mail-footer" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td align="center" style="padding-top:19px;font-size:13px;line-height:22px;">
                <p class="mail-muted" style="margin:0;color:#9db3a9;"><strong style="font-weight:700;">روزنامة الأنظمة السعودية</strong></p>
                <p dir="ltr" style="margin:2px 0 0;font-family:${codeFont};"><a class="mail-muted" href="${escapeHtml(origin.origin)}" style="color:#9db3a9;text-decoration:underline;">${escapeHtml(origin.host)}</a></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
