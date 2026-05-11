import OpenAI from 'openai';

type Provider = 'openai' | 'deepseek';
interface LLMRouterOptions {
    provider: Provider;
    /** .env 키 prefix. 기본: OPENAI_API_KEY_ 또는 DEEPSEEK_API_KEY_ */
    keyPrefix?: string;
    /** 429/402 시 최대 재시도 횟수. 기본: 5 */
    maxRetries?: number;
}
declare class LLMRouter {
    private apiKeys;
    private baseURL;
    private maxRetries;
    /** 키별 활성 요청 수 */
    private activeCount;
    /** 키별 클라이언트 캐시 */
    private clients;
    /** 비활성 키 (402 잔액 부족) */
    private deadKeys;
    constructor(options: LLMRouterOptions);
    /** 현재 사용 가능한 키 수 */
    get availableKeyCount(): number;
    /** 전체 키 수 */
    get totalKeyCount(): number;
    private getClient;
    /** Least-Connections: 활성 요청이 가장 적은 키 선택 */
    private pickLeastBusyKey;
    /** 다른 키로 넘겨야 하는 에러인지 판별 */
    private isKeyRotatableError;
    /** 402(잔액 부족)인지 판별 */
    private isInsufficientBalanceError;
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
    chat(params: OpenAI.ChatCompletionCreateParamsNonStreaming): Promise<OpenAI.ChatCompletion>;
    chat(params: OpenAI.ChatCompletionCreateParamsStreaming): Promise<AsyncIterable<OpenAI.ChatCompletionChunk>>;
}

export { LLMRouter, type LLMRouterOptions, type Provider };
