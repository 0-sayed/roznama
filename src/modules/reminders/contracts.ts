export type Channel = 'off' | 'email' | 'push';
export type DeliveryChannel = Exclude<Channel, 'off'>;
export type Clock = () => Date;
export interface Target {
  eventId: string | null;
  title: string;
  body: string;
}

export interface SendPolicy {
  origin: string;
  id: string;
  now: Date;
  deadline: Date;
  expiresAt?: Date;
}

export interface ProviderResult {
  state: 'accepted' | 'retryable' | 'rejected' | 'retired' | 'unknown';
  code: string;
  retryAfterAt?: Date;
}
