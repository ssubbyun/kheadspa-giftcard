'use client';

import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  AuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  User,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';

const SAME_ORIGIN_AUTH_HOSTS = new Set([
  'kheadspa-giftcard-staging.web.app',
  'kheadspa-giftcard-staging.firebaseapp.com',
  'gift.kheadspawellness.com',
  'kheadspa-giftcard.web.app',
  'kheadspa-giftcard.firebaseapp.com',
]);

function resolveAuthDomain(): string {
  const configured = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '';
  if (typeof window !== 'undefined' && SAME_ORIGIN_AUTH_HOSTS.has(window.location.hostname)) {
    return window.location.hostname;
  }
  return configured;
}

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '',
};

export function isFirebaseClientAuthConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId);
}

function getFirebaseClientApp(): FirebaseApp | null {
  if (typeof window === 'undefined' || !isFirebaseClientAuthConfigured()) {
    return null;
  }
  if (getApps().length > 0) {
    return getApp();
  }
  return initializeApp({
    ...firebaseConfig,
    authDomain: resolveAuthDomain(),
  });
}

export function getFirebaseClientAuth(): Auth | null {
  const app = getFirebaseClientApp();
  return app ? getAuth(app) : null;
}

export type SocialAuthProviderType = 'google' | 'apple';

export interface GoogleSignInResult {
  uid: string;
  email: string;
  displayName: string;
  idToken: string;
  provider?: SocialAuthProviderType;
  redirected?: boolean;
  handoffToAuthDomain?: string;
}

export type SocialSignInResult = GoogleSignInResult;

export function mapFirebaseAuthError(
  err: unknown,
  lang: 'ko' | 'en',
  provider: SocialAuthProviderType = 'google'
): string {
  const providerLabel = provider === 'apple' ? 'Apple' : 'Google';
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  if (code === 'auth/popup-blocked') {
    return lang === 'ko'
      ? `브라우저에서 팝업이 차단되어 ${providerLabel} 리다이렉트 로그인으로 전환합니다. 계속 진행해 주세요.`
      : `Pop-up was blocked by your browser. Redirecting to ${providerLabel} Sign-In...`;
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/redirect-cancelled-by-user'
  ) {
    return lang === 'ko'
      ? `${providerLabel} 로그인이 취소되었습니다. 다시 시도하거나 아래 입력란에 직접 정보를 입력해 주세요.`
      : `${providerLabel} sign-in was closed before completion. Please try again or enter your details below.`;
  }
  if (code === 'auth/web-storage-unsupported' || code === 'auth/missing-or-invalid-nonce') {
    return lang === 'ko'
      ? `모바일 브라우저 쿠키/저장소 제한으로 ${providerLabel} 리다이렉트를 완료할 수 없습니다. 아래 입력란에 직접 정보를 입력해 주세요.`
      : `Browser storage restrictions prevented ${providerLabel} Sign-In. Please enter your details below.`;
  }
  if (code === 'auth/configuration-not-found' || code === 'auth/operation-not-allowed') {
    return lang === 'ko'
      ? `${providerLabel} 로그인이 아직 이 환경에 활성화되지 않았습니다. 다른 로그인 방식 또는 직접 입력을 이용해 주세요.`
      : `${providerLabel} Sign-In is not enabled on this environment yet. Please use another sign-in option or enter your details manually.`;
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return lang === 'ko'
      ? '동일한 이메일이 다른 로그인 방식으로 이미 등록되어 있습니다. 기존 로그인 방식 또는 직접 입력을 이용해 주세요.'
      : 'An account with this email already exists with a different sign-in provider. Please use your original provider or enter your details below.';
  }
  if (code === 'auth/unauthorized-domain') {
    return lang === 'ko'
      ? `현재 도메인에서 ${providerLabel} 로그인이 승인되지 않았습니다. 아래 입력란에 직접 정보를 입력해 주세요.`
      : `This domain is not authorized for ${providerLabel} Sign-In. Please enter your details below.`;
  }
  if (code === 'auth/network-request-failed') {
    return lang === 'ko'
      ? `네트워크 연결 오류로 ${providerLabel} 로그인에 실패했습니다. 다시 시도해 주세요.`
      : `Network error during ${providerLabel} Sign-In. Please check your connection and try again.`;
  }
  if (
    err instanceof Error &&
    (err.message === 'GOOGLE_POPUP_TIMEOUT' || err.message === 'OAUTH_POPUP_TIMEOUT')
  ) {
    return lang === 'ko'
      ? `${providerLabel} 로그인 팝업 응답이 지연되거나 차단되었습니다. 팝업 차단을 해제하거나 아래 입력란에 직접 입력해 주세요.`
      : `${providerLabel} Sign-In pop-up timed out or was blocked. Please allow pop-ups or enter your details below.`;
  }
  return lang === 'ko'
    ? `${providerLabel} 로그인 중 문제가 발생했습니다. 아래 입력란에 직접 정보를 입력해 주세요.`
    : `Unable to complete ${providerLabel} Sign-In. Please try again or enter your details below.`;
}

export function shouldHandoffToAuthDomainForRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  const authDomain = resolveAuthDomain();
  if (!authDomain || !authDomain.endsWith('.firebaseapp.com')) return false;
  const host = window.location.hostname;
  return host !== authDomain && host.endsWith('.web.app');
}

function isMobileOrIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIpadOs =
    /Macintosh/i.test(ua) && Boolean(navigator.maxTouchPoints && navigator.maxTouchPoints > 1);
  return /iPhone|iPad|iPod|Android|CriOS|FxiOS|EdgiOS|Mobile/i.test(ua) || isIpadOs;
}

function detectUserAuthProvider(user: User): SocialAuthProviderType {
  const hasApple = user.providerData?.some((p) => p?.providerId === 'apple.com');
  return hasApple ? 'apple' : 'google';
}

async function userToGoogleSignInResult(
  user: User | null,
  providerOverride?: SocialAuthProviderType
): Promise<GoogleSignInResult | null> {
  if (!user) return null;
  const email = (user.email || user.providerData?.find((p) => p?.email)?.email || '')
    .trim()
    .toLowerCase();
  if (!email) return null;
  const idToken = await user.getIdToken();
  const displayName = (
    user.displayName ||
    user.providerData?.find((p) => p?.displayName)?.displayName ||
    ''
  ).trim();
  return {
    uid: user.uid,
    email,
    displayName,
    idToken,
    provider: providerOverride || detectUserAuthProvider(user),
  };
}

function createSocialProvider(providerType: SocialAuthProviderType): AuthProvider {
  if (providerType === 'apple') {
    const apple = new OAuthProvider('apple.com');
    apple.addScope('email');
    apple.addScope('name');
    return apple;
  }
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });
  return google;
}

async function signInWithSocialProvider(
  providerType: SocialAuthProviderType,
  options?: { forceRedirect?: boolean }
): Promise<SocialSignInResult> {
  const auth = getFirebaseClientAuth();
  const label = providerType === 'apple' ? 'Apple' : 'Google';
  if (!auth) {
    throw new Error(`${label} Sign-In is not configured for this environment yet.`);
  }

  const targetProviderId = providerType === 'apple' ? 'apple.com' : 'google.com';

  // Reuse an already signed-in Firebase user matching the requested provider without another popup/redirect.
  if (
    auth.currentUser &&
    auth.currentUser.providerData?.some((p) => p?.providerId === targetProviderId)
  ) {
    try {
      const existing = await userToGoogleSignInResult(auth.currentUser, providerType);
      if (existing) {
        return existing;
      }
    } catch {
      // Token refresh failed; proceed with interactive sign-in.
    }
  }

  const provider = createSocialProvider(providerType);

  const triggerRedirectOrHandoff = async (): Promise<SocialSignInResult> => {
    if (shouldHandoffToAuthDomainForRedirect()) {
      return {
        uid: '',
        email: '',
        displayName: '',
        idToken: '',
        provider: providerType,
        handoffToAuthDomain: firebaseConfig.authDomain,
      };
    }
    await signInWithRedirect(auth, provider);
    return {
      uid: '',
      email: '',
      displayName: '',
      idToken: '',
      provider: providerType,
      redirected: true,
    };
  };

  // On mobile/iOS browsers (including iOS Safari & iOS Chrome), skip signInWithPopup and redirect directly
  // so WKWebView does not lose user activation or crash on popup-to-redirect fallback.
  if (isMobileOrIosBrowser() || options?.forceRedirect) {
    return triggerRedirectOrHandoff();
  }

  try {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const popupTimeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error(providerType === 'google' ? 'GOOGLE_POPUP_TIMEOUT' : 'OAUTH_POPUP_TIMEOUT')),
        12000
      );
    });
    const cred = await Promise.race([signInWithPopup(auth, provider), popupTimeout]).finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    });
    const result = await userToGoogleSignInResult(cred.user, providerType);
    if (!result) {
      throw new Error(`${label} account did not return an email address.`);
    }
    return result;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/popup-blocked') {
      return triggerRedirectOrHandoff();
    }
    throw err;
  }
}

export async function signInWithGoogleForBooking(options?: {
  forceRedirect?: boolean;
}): Promise<GoogleSignInResult> {
  return signInWithSocialProvider('google', options);
}

export async function signInWithAppleForAuth(options?: {
  forceRedirect?: boolean;
}): Promise<SocialSignInResult> {
  return signInWithSocialProvider('apple', options);
}

export async function consumeGoogleRedirectResult(): Promise<GoogleSignInResult | null> {
  const auth = getFirebaseClientAuth();
  if (!auth) return null;
  const res = await getRedirectResult(auth);
  if (res?.user) {
    return userToGoogleSignInResult(res.user);
  }
  if (auth.currentUser) {
    return userToGoogleSignInResult(auth.currentUser).catch(() => null);
  }
  return null;
}

export function subscribeBookingAuthState(
  onUser: (user: GoogleSignInResult | null) => void
): () => void {
  const auth = getFirebaseClientAuth();
  if (!auth) return () => {};
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      onUser(null);
      return;
    }
    userToGoogleSignInResult(user)
      .then((res) => onUser(res))
      .catch(() => onUser(null));
  });
}

export async function signOutBookingAuth(): Promise<void> {
  const auth = getFirebaseClientAuth();
  if (auth) {
    await signOut(auth);
  }
}

export async function getFreshBookingIdToken(): Promise<string | null> {
  const auth = getFirebaseClientAuth();
  if (!auth || !auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken(true);
  } catch {
    return null;
  }
}
