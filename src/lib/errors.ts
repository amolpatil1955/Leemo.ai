export type ErrorCode =
  | 'insecure-context'
  | 'mic-unsupported'
  | 'mic-denied'
  | 'mic-not-found'
  | 'mic-busy'
  | 'mic-lost'
  | 'audio-init'
  | 'provider-unconfigured'
  | 'rate-limited'
  | 'session-limit'
  | 'idle-timeout'
  | 'network'
  | 'offline'
  | 'auth'
  | 'quota'
  | 'upstream'
  | 'bad-request'
  | 'unknown';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly retryAfterSeconds?: number;
  readonly detail?: string;

  constructor(code: ErrorCode, message?: string, options: { retryAfterSeconds?: number; detail?: string; cause?: unknown } = {}) {
    super(message ?? describeError(code).message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.detail = options.detail;
  }
}

export type ErrorAction = 'retry' | 'settings' | 'none';

export interface ErrorDescription {
  title: string;
  message: string;
  action: ErrorAction;
}

const DESCRIPTIONS: Record<ErrorCode, ErrorDescription> = {
  'insecure-context': {
    title: 'Secure connection required',
    message: 'Microphone access only works over HTTPS or on localhost.',
    action: 'none',
  },
  'mic-unsupported': {
    title: 'Microphone not supported',
    message: 'This browser cannot capture audio. Try a recent Chrome, Edge, Safari or Firefox.',
    action: 'none',
  },
  'mic-denied': {
    title: 'Microphone blocked',
    message: 'Allow microphone access from the lock icon in the address bar, then try again.',
    action: 'retry',
  },
  'mic-not-found': {
    title: 'No microphone found',
    message: 'Connect a microphone or choose another input in Settings.',
    action: 'settings',
  },
  'mic-busy': {
    title: 'Microphone is busy',
    message: 'Another app is using the microphone. Close it and try again.',
    action: 'retry',
  },
  'mic-lost': {
    title: 'Microphone disconnected',
    message: 'The microphone stopped responding. Reconnect it and start again.',
    action: 'retry',
  },
  'audio-init': {
    title: 'Audio could not start',
    message: 'The audio engine failed to start. Reload the page and try again.',
    action: 'retry',
  },
  'provider-unconfigured': {
    title: 'AI provider not configured',
    message: 'This provider has no API key on the server. Pick another provider or use the Echo demo.',
    action: 'settings',
  },
  'rate-limited': {
    title: 'Slow down a little',
    message: 'Too many requests right now. Please wait a moment and try again.',
    action: 'retry',
  },
  'session-limit': {
    title: 'Session limit reached',
    message: 'Conversations are limited in length. Tap the mic to start a fresh one.',
    action: 'retry',
  },
  'idle-timeout': {
    title: 'Conversation paused',
    message: 'Leemo ended the call after a few quiet minutes. Tap the mic to talk again.',
    action: 'retry',
  },
  network: {
    title: 'Connection problem',
    message: 'Leemo lost the connection to the AI service.',
    action: 'retry',
  },
  offline: {
    title: 'You are offline',
    message: 'Check your internet connection. Leemo will be ready when you are back online.',
    action: 'none',
  },
  auth: {
    title: 'Authentication failed',
    message: 'The AI provider rejected the server credentials. Check the API key configuration.',
    action: 'settings',
  },
  quota: {
    title: 'AI quota exhausted',
    message: 'The provider quota for this API key is used up. Try the other provider or come back later.',
    action: 'settings',
  },
  upstream: {
    title: 'AI service error',
    message: 'The AI provider returned an error. Please try again.',
    action: 'retry',
  },
  'bad-request': {
    title: 'Request rejected',
    message: 'The request was not valid. Please reload the page.',
    action: 'retry',
  },
  unknown: {
    title: 'Something went wrong',
    message: 'An unexpected error occurred. Please try again.',
    action: 'retry',
  },
};

export function describeError(code: ErrorCode): ErrorDescription {
  return DESCRIPTIONS[code] ?? DESCRIPTIONS.unknown;
}

/** Maps getUserMedia / Web Audio failures to friendly, actionable errors. */
export function micErrorFrom(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const name = (error as { name?: string } | null)?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return new AppError('mic-denied', undefined, { cause: error });
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return new AppError('mic-not-found', undefined, { cause: error });
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return new AppError('mic-busy', undefined, { cause: error });
    case 'TypeError':
      return new AppError('mic-unsupported', undefined, { cause: error });
    default:
      return new AppError('audio-init', undefined, { cause: error });
  }
}

/** Maps an HTTP status from our own API routes to an error code. */
export function codeFromStatus(status: number): ErrorCode {
  if (status === 429) return 'rate-limited';
  if (status === 503) return 'provider-unconfigured';
  if (status === 401 || status === 403) return 'auth';
  if (status === 400 || status === 413 || status === 415) return 'bad-request';
  if (status === 402) return 'quota';
  return 'upstream';
}
