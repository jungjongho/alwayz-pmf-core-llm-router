import OpenAI from 'openai';

export type Provider = 'openai' | 'deepseek';

export interface LLMRouterOptions {
  provider: Provider;
  /** .env 키 prefix. 기본: OPENAI_API_KEY_ 또는 DEEPSEEK_API_KEY_ */
  keyPrefix?: string;
  /** 429/402 시 최대 재시도 횟수. 기본: 5 */
  maxRetries?: number;
}

const BASE_URLS: Record<Provider, string | undefined> = {
  openai: undefined,
  deepseek: 'https://api.deepseek.com',
};

const DEFAULT_PREFIXES: Record<Provider, string> = {
  openai: 'OPENAI_API_KEY_',
  deepseek: 'DEEPSEEK_API_KEY_',
};

export class LLMRouter {
  private apiKeys: string[];
  private baseURL: string | undefined;
  private maxRetries: number;
  /** 키별 활성 요청 수 */
  private activeCount = new Map<string, number>();
  /** 키별 클라이언트 캐시 */
  private clients = new Map<string, OpenAI>();
  /** 비활성 키 (402 잔액 부족) */
  private deadKeys = new Set<string>();

  constructor(options: LLMRouterOptions) {
    const { provider, maxRetries = 5 } = options;

    if (!Object.prototype.hasOwnProperty.call(BASE_URLS, provider)) {
      throw new Error(`지원하지 않는 provider: ${provider}`);
    }

    this.baseURL = BASE_URLS[provider];
    this.maxRetries = maxRetries;

    const prefix = options.keyPrefix ?? DEFAULT_PREFIXES[provider];

    this.apiKeys = Object.entries(process.env)
      .filter(([k]) => k.startsWith(prefix))
      .map(([, v]) => v!)
      .filter(Boolean);

    if (this.apiKeys.length === 0) {
      throw new Error(
        `API 키를 찾을 수 없습니다. .env에 ${prefix}0, ${prefix}1, ... 형태로 추가하세요.`,
      );
    }

    // 활성 카운터 초기화
    for (const key of this.apiKeys) {
      this.activeCount.set(key, 0);
    }
  }

  /** 현재 사용 가능한 키 수 */
  get availableKeyCount(): number {
    return this.apiKeys.filter((k) => !this.deadKeys.has(k)).length;
  }

  /** 전체 키 수 */
  get totalKeyCount(): number {
    return this.apiKeys.length;
  }

  private getClient(apiKey: string): OpenAI {
    let client = this.clients.get(apiKey);
    if (!client) {
      client = new OpenAI({
        apiKey,
        ...(this.baseURL && { baseURL: this.baseURL }),
      });
      this.clients.set(apiKey, client);
    }
    return client;
  }

  /** Least-Connections: 활성 요청이 가장 적은 키 선택 */
  private pickLeastBusyKey(): string | null {
    let bestKey: string | null = null;
    let bestCount = Infinity;

    for (const key of this.apiKeys) {
      if (this.deadKeys.has(key)) continue;
      const count = this.activeCount.get(key) ?? 0;
      if (count < bestCount) {
        bestCount = count;
        bestKey = key;
      }
    }

    return bestKey;
  }

  /** 다른 키로 넘겨야 하는 에러인지 판별 */
  private isKeyRotatableError(e: unknown): boolean {
    if (e instanceof OpenAI.APIError) {
      return e.status === 429 || e.status === 402;
    }
    return false;
  }

  /** 402(잔액 부족)인지 판별 */
  private isInsufficientBalanceError(e: unknown): boolean {
    if (e instanceof OpenAI.APIError) {
      return e.status === 402;
    }
    return false;
  }

  /**
   * Chat completions 호출. Least-Connections로 키 선택, 실패 시 자동 재시도.
   *
   * @example
   * const router = new LLMRouter({ provider: 'openai' });
   * const res = await router.chat({
   *   model: 'gpt-4o',
   *   messages: [{ role: 'user', content: 'hello' }],
   * });
   */
  async chat(
    params: OpenAI.ChatCompletionCreateParamsNonStreaming,
  ): Promise<OpenAI.ChatCompletion>;
  async chat(
    params: OpenAI.ChatCompletionCreateParamsStreaming,
  ): Promise<AsyncIterable<OpenAI.ChatCompletionChunk>>;
  async chat(
    params: OpenAI.ChatCompletionCreateParams,
  ): Promise<OpenAI.ChatCompletion | AsyncIterable<OpenAI.ChatCompletionChunk>> {
    let lastError: unknown = null;

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const key = this.pickLeastBusyKey();

      if (!key) {
        break;
      }

      const client = this.getClient(key);
      this.activeCount.set(key, (this.activeCount.get(key) ?? 0) + 1);

      try {
        const result = await client.chat.completions.create(params as any) as any;
        return result;
      } catch (e) {
        if (this.isKeyRotatableError(e)) {
          // 402 잔액 부족이면 영구 비활성
          if (this.isInsufficientBalanceError(e)) {
            this.deadKeys.add(key);
          }
          lastError = e;
          continue;
        }
        throw e;
      } finally {
        this.activeCount.set(key, (this.activeCount.get(key) ?? 1) - 1);
      }
    }

    throw lastError ?? new Error('모든 API 키가 사용 불가 상태입니다');
  }
}
