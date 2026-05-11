const OpenAI = require("openai");

class LLMRouter {
  /**
   * @param {Object} options
   * @param {"openai"|"deepseek"} options.provider
   * @param {string} [options.keyPrefix] - .env 키 prefix (기본: OPENAI_API_KEY_ 또는 DEEPSEEK_API_KEY_)
   * @param {number} [options.maxRetries=5] - 429/402 시 최대 재시도 횟수
   */
  constructor({ provider = "openai", keyPrefix, maxRetries = 5 } = {}) {
    if (!["openai", "deepseek"].includes(provider)) {
      throw new Error(`지원하지 않는 provider: ${provider}`);
    }

    this.provider = provider;
    this.maxRetries = maxRetries;
    this.baseURL =
      provider === "deepseek" ? "https://api.deepseek.com" : undefined;

    const prefix =
      keyPrefix ||
      (provider === "deepseek" ? "DEEPSEEK_API_KEY_" : "OPENAI_API_KEY_");

    this.apiKeys = Object.entries(process.env)
      .filter(([k]) => k.startsWith(prefix))
      .map(([, v]) => v);

    if (this.apiKeys.length === 0) {
      throw new Error(
        `API 키를 찾을 수 없습니다. .env에 ${prefix}0, ${prefix}1, ... 형태로 추가하세요.`
      );
    }

    // 키별 활성 요청 수
    this._active = new Map(this.apiKeys.map((k) => [k, 0]));
    // 클라이언트 캐시
    this._clients = new Map();
    // 비활성 키 (402 잔액 부족)
    this._deadKeys = new Set();
  }

  get availableKeyCount() {
    return this.apiKeys.filter((k) => !this._deadKeys.has(k)).length;
  }

  get totalKeyCount() {
    return this.apiKeys.length;
  }

  _getClient(apiKey) {
    if (!this._clients.has(apiKey)) {
      const opts = { apiKey };
      if (this.baseURL) opts.baseURL = this.baseURL;
      this._clients.set(apiKey, new OpenAI(opts));
    }
    return this._clients.get(apiKey);
  }

  /** Least-Connections: 활성 요청이 가장 적은 키 선택 */
  _pickLeastBusyKey() {
    let bestKey = null;
    let bestCount = Infinity;

    for (const key of this.apiKeys) {
      if (this._deadKeys.has(key)) continue;
      const count = this._active.get(key) || 0;
      if (count < bestCount) {
        bestCount = count;
        bestKey = key;
      }
    }
    return bestKey;
  }

  _isRotatableError(e) {
    return e?.status === 429 || e?.status === 402;
  }

  /**
   * Chat completions 호출. Least-Connections로 키 선택, 실패 시 자동 재시도.
   *
   * @example
   * const response = await router.chat({
   *   model: "gpt-4o",
   *   messages: [{ role: "user", content: "hello" }],
   * });
   */
  async chat(params) {
    let lastError = null;

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const key = this._pickLeastBusyKey();
      if (!key) break;

      const client = this._getClient(key);
      this._active.set(key, (this._active.get(key) || 0) + 1);

      try {
        return await client.chat.completions.create(params);
      } catch (e) {
        if (this._isRotatableError(e)) {
          if (e?.status === 402) this._deadKeys.add(key);
          lastError = e;
          continue;
        }
        throw e;
      } finally {
        this._active.set(key, Math.max(0, (this._active.get(key) || 1) - 1));
      }
    }

    throw lastError || new Error("모든 API 키가 사용 불가 상태입니다");
  }

  /**
   * 스트리밍 호출.
   *
   * @example
   * const stream = await router.stream({
   *   model: "gpt-4o",
   *   messages: [{ role: "user", content: "hello" }],
   * });
   * for await (const chunk of stream) {
   *   process.stdout.write(chunk.choices[0]?.delta?.content || "");
   * }
   */
  async stream(params) {
    return this.chat({ ...params, stream: true });
  }
}

module.exports = { LLMRouter };
