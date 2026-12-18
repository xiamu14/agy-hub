export type KeychainSecretEncoding = "utf8" | "hex";

export type KeychainSecret = {
  encoding: KeychainSecretEncoding;
  value: string;
};

export type StoredAuth = {
  version: 1;
  service: string;
  account: string;
  encoding: KeychainSecretEncoding;
  value: string;
  fingerprint: string;
  savedAt: string;
};

export type AccountMeta = {
  alias: string;
  email: string | null;
  fingerprint: string;
  createdAt: string;
  updatedAt: string;
};

export type AccountRecord = {
  alias: string;
  createdAt: string;
};

export type AccountsState = {
  version: 1;
  accounts: AccountRecord[];
  activeAccount: string | null;
  updatedAt: string;
};

export type QuotaBucket = {
  id: string;
  name: string;
  window: string;
  remainingFraction: number;
  percentLeft: number;
  resetTime: string | null;
  description: string | null;
};

export type QuotaGroup = {
  name: string;
  description: string | null;
  buckets: QuotaBucket[];
};

export type AccountQuota = {
  version: 1;
  groups: QuotaGroup[];
  updatedAt: string;
};

export type AccountSummary = {
  alias: string;
  isActive: boolean;
  hasAuth: boolean;
  meta: AccountMeta | null;
  quota: AccountQuota | null;
};

export interface KeychainStore {
  readonly service: string;
  readonly account: string;
  readSecret(): Promise<KeychainSecret | null>;
  writeSecret(secret: KeychainSecret): Promise<void>;
  deleteSecret(): Promise<boolean>;
}

export type FetchQuotaFn = () => Promise<AccountQuota>;

export type CommandContext = {
  appHome: string;
  keychain: KeychainStore;
  fetchQuota: FetchQuotaFn;
  stdout: NodeJS.WriteStream;
  stderr: NodeJS.WriteStream;
  stdin: NodeJS.ReadStream;
};
