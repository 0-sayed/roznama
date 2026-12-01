'use client';

import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { onboardingCopy as copy } from '../../preferences/onboarding-copy';
import { OnboardingShell } from '../../preferences/ui/onboarding-shell';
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
  const [email, setEmail] = useState('');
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
            className="onboarding-button"
            type="submit"
            form={choosing ? 'email-form' : 'otp-form'}
            disabled={busy}
          >
            {choosing ? labels.sendCode : labels.submitCode}
          </button>
        )
      }
    >
      <p className="onboarding-lead">{labels.lead}</p>
      {choosing ? (
        <>
          {googleEnabled && (
            <button
              className="onboarding-secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                void google();
              }}
            >
              {labels.google}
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
                value={email}
                type="email"
                dir="ltr"
                inputMode="email"
                autoComplete="email"
                placeholder={labels.emailPlaceholder}
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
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
    </OnboardingShell>
  );
}
