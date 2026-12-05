'use client';

import { PaperPlaneRightIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { onboardingCopy as copy } from '../../preferences/onboarding-copy';
import { OnboardingShell } from '../../preferences/ui/onboarding-shell';
import { SignInLegalNotice } from '../../legal/legal-links';
import { emailAddress } from '../identity';

const labels = copy.signin;
const genericFailure = 'تعذّر تسجيل الدخول. جرّب مرة ثانية.';
const codeFailure = 'تعذّر تأكيد الرمز. تأكد منه أو اطلب رمزًا جديدًا.';

async function post(action: string, body: object) {
  return fetch('/api/onboarding/auth/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function SignInForm({
  intent,
  failed,
  googleEnabled,
  emailEnabled,
}: {
  intent: 'setup' | 'existing';
  failed: boolean;
  googleEnabled: boolean;
  emailEnabled: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<'choose' | 'code'>('choose');
  const [previousEmail, setPreviousEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState(failed ? genericFailure : '');
  const [busy, setBusy] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!sentTo) {
      const url = new URL(window.location.href);
      if (url.searchParams.get('step') === 'code') {
        url.searchParams.delete('step');
        window.history.replaceState(null, '', url);
        emailInput.current?.focus();
      }
    }
    function onPop() {
      const query = new URLSearchParams(window.location.search);
      setStep(query.get('step') === 'code' && sentTo ? 'code' : 'choose');
      setOtp('');
      setError('');
    }
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }, [sentTo]);

  useEffect(() => {
    if (step === 'code') codeInput.current?.focus();
    else if (sentTo) emailInput.current?.focus();
  }, [sentTo, step]);

  async function google() {
    setBusy(true);
    setError('');
    try {
      const response = await post('google', { intent });
      if (!response.ok) throw new Error('Google initialization failed');
      const result = z.object({ url: z.url() }).parse(await response.json());
      window.location.assign(result.url);
    } catch {
      setError(genericFailure);
      setBusy(false);
    }
  }

  async function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const email = emailInput.current?.value ?? '';
    const normalized = emailAddress.safeParse(email);
    if (!normalized.success) {
      setError(labels.emailError);
      emailInput.current?.focus();
      return;
    }
    setBusy(true);
    try {
      if (!(await post('request-code', { email: normalized.data })).ok) {
        throw new Error('Code request failed');
      }
      const url = new URL(window.location.href);
      url.searchParams.delete('status');
      url.searchParams.set('step', 'code');
      window.history.pushState(null, '', url);
      setPreviousEmail(email);
      setSentTo(normalized.data);
      setOtp('');
      setStep('code');
    } catch {
      setError(genericFailure);
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!/^\d{6}$/.test(otp)) {
      setError(labels.codeError);
      codeInput.current?.focus();
      return;
    }
    setBusy(true);
    try {
      if (
        !(await post('verify-code', { email: sentTo, code: otp, intent })).ok
      ) {
        throw new Error('Code verification failed');
      }
      setOtp('');
      router.replace('/onboarding/complete?via=email');
    } catch {
      setError(codeFailure);
      codeInput.current?.focus();
      setBusy(false);
    }
  }

  const choosing = step === 'choose';
  const [sentBefore, sentAfter] = labels.sentTo.split('{email}');
  return (
    <OnboardingShell
      title={labels.title}
      back={intent === 'setup' ? '/reminders' : '/'}
      actions={
        emailEnabled && (
          <button
            className="onboarding-button onboarding-icon-action"
            type="submit"
            form={choosing ? 'email-form' : 'otp-form'}
            disabled={busy}
          >
            {choosing ? labels.sendCode : labels.submitCode}
            {choosing && (
              <PaperPlaneRightIcon
                className="send-icon"
                size={18}
                aria-hidden="true"
                focusable="false"
              />
            )}
          </button>
        )
      }
    >
      <p className="onboarding-lead">{labels.lead}</p>
      {choosing ? (
        <>
          {googleEnabled && (
            <button
              className="google-sign-in"
              type="button"
              disabled={busy}
              onClick={() => {
                void google();
              }}
            >
              {/* Four-color mark from Google's official HTML button configurator. */}
              <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{labels.google}</span>
            </button>
          )}
          {googleEnabled && emailEnabled && (
            <p className="onboarding-or">{labels.or}</p>
          )}
          {emailEnabled && (
            <form
              id="email-form"
              className="onboarding-form"
              noValidate
              onSubmit={(event) => {
                void send(event);
              }}
            >
              <label htmlFor="email-address">{labels.email}</label>
              <input
                id="email-address"
                ref={emailInput}
                defaultValue={previousEmail}
                type="email"
                dir="ltr"
                inputMode="email"
                autoComplete="email"
                placeholder={labels.emailPlaceholder}
              />
              <p className="onboarding-small">{labels.emailNote}</p>
            </form>
          )}
          {!googleEnabled && !emailEnabled && (
            <p className="onboarding-note">تسجيل الدخول غير متاح الآن.</p>
          )}
        </>
      ) : (
        <>
          <form
            id="otp-form"
            className="onboarding-form"
            noValidate
            onSubmit={(event) => {
              void verify(event);
            }}
          >
            <p className="onboarding-small">
              {sentBefore}
              <span dir="ltr">{sentTo}</span>
              {sentAfter}
            </p>
            <label htmlFor="otp-code">{labels.code}</label>
            <input
              id="otp-code"
              ref={codeInput}
              value={otp}
              className="onboarding-otp"
              type="text"
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder={labels.codePlaceholder}
              onChange={(event) => {
                setOtp(event.target.value.replace(/\D/g, '').slice(0, 6));
              }}
            />
          </form>
          <button
            type="button"
            className="onboarding-link onboarding-change-email"
            disabled={busy}
            onClick={() => {
              window.history.back();
            }}
          >
            {labels.changeEmail}
          </button>
        </>
      )}
      {error && (
        <p className="onboarding-error" role="alert">
          {error}
        </p>
      )}
      <SignInLegalNotice />
    </OnboardingShell>
  );
}
