import { describe, it, expect } from "vitest";
import {
  aiProviderRoutingSchema,
  aiRoutingHarness,
  aiRoutingModel,
  createAiConnectionSchema,
  isAiConnectionCompatible,
} from "@paperclipai/shared";
import { managedProviderRouting } from "../services/ai-provider-routing.js";

describe("provider routing", () => {
  it("routes managed OpenRouter accounts to direct and native Pi without OpenCode configuration", () => {
    const routing = aiProviderRoutingSchema.parse({ kind: "openrouter", protocol: "chat" });
    expect(aiRoutingHarness("paperclip_runner", "acpx", "pi")).toBe("pi_local");
    for (const adapterType of ["pi_local", "paperclip_runner"]) {
      expect(isAiConnectionCompatible({ provider: "openrouter", method: "api_key", routing }, adapterType, "openrouter/anthropic/model", "acpx", "pi")).toBe(true);
    }
    expect(aiRoutingModel(routing, "pi_local", "anthropic/model")).toBe("openrouter/anthropic/model");
    expect(aiRoutingModel(routing, "pi_local", "openrouter/anthropic/model")).toBe("openrouter/anthropic/model");
    const projected = managedProviderRouting(routing, "pi_local", "selected-pi-key", "anthropic/model");
    expect(projected).toMatchObject({ config: { model: "openrouter/anthropic/model" }, env: { OPENROUTER_API_KEY: "selected-pi-key" } });
    expect(projected.env).not.toHaveProperty("OPENCODE_CONFIG_CONTENT");
    expect(isAiConnectionCompatible({ provider: "openai", method: "api_key", routing: aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "chat", baseUrl: "https://gateway.example/v1" }) }, "pi_local", "paperclip/custom")).toBe(true);
    expect(isAiConnectionCompatible({ provider: "openai", method: "api_key", routing: aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "responses", baseUrl: "https://gateway.example/v1" }) }, "pi_local", "paperclip/custom")).toBe(false);
  });

  it("projects Pi gateway connections into a managed paperclip provider", () => {
    const chat = managedProviderRouting(aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "chat", baseUrl: "https://gateway.example/v1" }), "pi_local", "fixture-secret", "Daily-use");
    const chatProvider = JSON.parse(chat.env.PAPERCLIP_PI_PROVIDERS).paperclip;
    expect(chat.config.model).toBe("paperclip/Daily-use");
    expect(chatProvider).toMatchObject({ baseUrl: "https://gateway.example/v1", api: "openai-completions", apiKey: "$PAPERCLIP_AI_PROVIDER_KEY", compat: { supportsDeveloperRole: false } });
    expect(chatProvider.models[0].id).toBe("Daily-use");
    expect(chat.env.PAPERCLIP_PI_PROVIDERS).not.toContain("fixture-secret");
    const messages = managedProviderRouting(aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "messages", baseUrl: "https://gateway.example/v1", auth: "bearer" }), "pi_local", "fixture-secret", "paperclip/Daily-use");
    const messagesProvider = JSON.parse(messages.env.PAPERCLIP_PI_PROVIDERS).paperclip;
    expect(messagesProvider).toMatchObject({ baseUrl: "https://gateway.example", api: "anthropic-messages", authHeader: true });
    expect(messages.config.model).toBe("paperclip/Daily-use");
  });
  it("declares a context window for Pi gateway models so large prompts keep an output budget", () => {
    const model = (kind: "gateway" | "local", models: object[] = []) => {
      const route = aiProviderRoutingSchema.parse({ kind, protocol: "messages", baseUrl: kind === "local" ? "http://localhost:1234" : "https://gateway.example/v1", models });
      return JSON.parse(managedProviderRouting(route, "pi_local", "k", "paperclip/Daily-use").env.PAPERCLIP_PI_PROVIDERS!).paperclip.models[0];
    };
    expect(model("gateway").contextWindow).toBe(1_000_000);
    expect(model("gateway")).not.toHaveProperty("maxTokens");
    expect(model("gateway", [{ id: "Daily-use", contextWindow: 200_000, maxTokens: 8_000 }])).toMatchObject({ contextWindow: 200_000, maxTokens: 8_000 });
    expect(model("local")).not.toHaveProperty("contextWindow");
  });
  it.each(["openai", "anthropic", "google", "openrouter"] as const)("accepts Pi %s API keys only for matching models", provider => {
    expect(isAiConnectionCompatible({ provider, method: "api_key" }, "paperclip_runner", `${provider}/model`, "acpx", "pi")).toBe(true);
    expect(isAiConnectionCompatible({ provider, method: "subscription" }, "pi_local", `${provider}/model`)).toBe(false);
    expect(isAiConnectionCompatible({ provider, method: "subscription", mode: "responsible_user" }, "pi_local", `${provider}/model`)).toBe(true);
    expect(isAiConnectionCompatible({ provider, method: "api_key" }, "pi_local", "different/model")).toBe(false);
  });
  it.each(["openai", "anthropic", "google", "xai", "openrouter"] as const)("accepts OpenCode %s API keys only for matching models and rejects subscriptions", provider => {
    expect(isAiConnectionCompatible({ provider, method: "api_key" }, "opencode_local", `${provider}/model`)).toBe(true);
    expect(isAiConnectionCompatible({ provider, method: "api_key" }, "paperclip_runner", `${provider}/model`, "opencode")).toBe(true);
    expect(isAiConnectionCompatible({ provider, method: "subscription" }, "opencode_local", `${provider}/model`)).toBe(false);
    expect(isAiConnectionCompatible({ provider, method: "subscription", mode: "responsible_user" }, "opencode_local", `${provider}/model`)).toBe(true);
    expect(isAiConnectionCompatible({ provider, method: "api_key" }, "opencode_local", "different/model")).toBe(false);
  });
  it.each([
    "https://user:secret@gateway.example/v1",
    "https://gateway.example/v1?key=secret",
    "http://169.254.169.254/",
    "file:///tmp/secret",
    "https://gateway.example/#secret",
  ])("rejects unsafe or credential-bearing endpoint %s", (baseUrl) => {
    expect(
      aiProviderRoutingSchema.safeParse({
        kind: "gateway",
        protocol: "responses",
        baseUrl,
      }).success,
    ).toBe(false);
  });
  it("requires exactly the selected credential and disallows routed subscriptions", () => {
    const input = {
      provider: "openai",
      method: "api_key",
      name: "Local",
      ownership: "personal",
      routing: {
        kind: "local",
        protocol: "responses",
        auth: "none",
        baseUrl: "http://localhost:11434/v1",
      },
    };
    expect(createAiConnectionSchema.safeParse(input).success).toBe(true);
    expect(
      createAiConnectionSchema.safeParse({ ...input, apiKey: "unwanted" })
        .success,
    ).toBe(false);
    expect(
      createAiConnectionSchema.safeParse({
        ...input,
        method: "subscription",
        loginSessionId: "session",
      }).success,
    ).toBe(false);
  });
  it.each([
    "http://localhost:11434/v1",
    "http://127.0.0.1:8080/v1",
    "http://127.0.1.1:8000/v1",
    "http://[::1]:11434/v1",
    "http://10.0.0.5:8000/v1",
    "http://172.16.0.10:11434/v1",
    "http://172.31.255.254:8080/v1",
    "http://192.168.1.50:8080/v1",
    "https://192.168.1.50:8080/v1",
    "http://[fd00::1]:8080/v1",
    "http://[fd12:3456:789a::]:8080/v1",
  ])("allows private-network local endpoint %s", (baseUrl) => {
    expect(
      aiProviderRoutingSchema.safeParse({
        kind: "local",
        protocol: "chat",
        auth: "none",
        baseUrl,
      }).success,
    ).toBe(true);
  });
  it.each([
    "http://example.com/v1",
    "https://example.com/v1",
    "http://169.254.169.254/latest/meta-data/",
    "https://169.254.169.254/",
    "http://100.100.100.200/latest/meta-data/",
    "http://100.64.0.10:8080/v1",
    "http://[fd00:ec2::254]/latest/meta-data/",
    "http://[fe80::1]:8080/v1",
    "http://[::ffff:169.254.169.254]/v1",
    "http://model-server.local:8080/v1",
    "http://0.0.0.0:8080/v1",
    "http://172.15.0.1:8000/v1",
    "http://172.32.0.1:8000/v1",
    "http://192.168.1.50:8080/v1?token=secret",
    "http://user:pass@192.168.1.50:8080/v1",
    "file:///tmp/secret",
  ])("rejects public, link-local, or unsafe local endpoint %s", (baseUrl) => {
    expect(
      aiProviderRoutingSchema.safeParse({
        kind: "local",
        protocol: "chat",
        auth: "none",
        baseUrl,
      }).success,
    ).toBe(false);
  });
  it("still requires HTTPS for non-loopback gateway endpoints", () => {
    expect(
      aiProviderRoutingSchema.safeParse({
        kind: "gateway",
        protocol: "chat",
        baseUrl: "http://192.168.1.50:8080/v1",
      }).success,
    ).toBe(false);
    expect(
      aiProviderRoutingSchema.safeParse({
        kind: "gateway",
        protocol: "chat",
        baseUrl: "https://192.168.1.50:8080/v1",
      }).success,
    ).toBe(true);
  });
  it("rejects unsupported protocols and excluded remote adapters", () => {
    const routing = aiProviderRoutingSchema.parse({
      kind: "gateway",
      protocol: "chat",
      baseUrl: "https://gateway.example/v1",
    });
    for (const adapter of [
      "codex_local",
      "claude_local",
      "http",
      "process",
      "openclaw_gateway",
      "hermes_gateway",
      "acpx_local",
    ])
      expect(
        isAiConnectionCompatible(
          { provider: "openai", method: "api_key", routing },
          adapter,
        ),
      ).toBe(false);
    expect(
      isAiConnectionCompatible(
        { provider: "openai", method: "api_key", routing },
        "opencode_local",
      ),
    ).toBe(true);
    expect(
      isAiConnectionCompatible(
        { provider: "openai", method: "api_key", routing },
        "paperclip_runner",
        "model",
        "aws_agentcore",
      ),
    ).toBe(false);
  });
  it.each(["gateway", "openrouter"] as const)("uses a terminal-filtered secret variable for Hermes %s authentication", kind => {
    const route = aiProviderRoutingSchema.parse({ kind, protocol: "chat", auth: "bearer", ...(kind === "gateway" ? { baseUrl: "https://gateway.example/v1" } : {}) });
    const projected = managedProviderRouting(route, "hermes_local", "selected-key", "fixture-model");
    expect(projected.env.OPENAI_API_KEY).toBe("selected-key");
    expect(projected.env.PAPERCLIP_AI_PROVIDER_KEY).toBeUndefined();
    expect(projected.hermesConfig).toContain('api_key: "${OPENAI_API_KEY}"');
    expect(projected.hermesConfig).not.toContain("selected-key");
    expect(Object.entries(projected.env).filter(([, value]) => value === "selected-key").map(([name]) => name)).toEqual(kind === "openrouter" ? ["OPENAI_API_KEY", "OPENROUTER_API_KEY"] : ["OPENAI_API_KEY"]);
  });
  it("routes OpenRouter through each harness's protocol without putting secrets in Codex config", () => {
    const routing = aiProviderRoutingSchema.parse({
      kind: "openrouter",
      protocol: "responses",
    });
    const codex = managedProviderRouting(
      routing,
      "codex_local",
      "fixture-secret",
      "openai/gpt-5.4",
    );
    expect(codex.codexConfig).toContain('wire_api = "responses"');
    expect(codex.codexConfig).not.toContain("fixture-secret");
    const claude = managedProviderRouting(
      routing,
      "claude_local",
      "fixture-secret",
      "anthropic/claude-sonnet-4.6",
    );
    expect(claude.env.ANTHROPIC_BASE_URL).toBe("https://openrouter.ai/api");
    expect(claude.env.ANTHROPIC_AUTH_TOKEN).toBe("fixture-secret");
    expect(claude.env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe(
      "anthropic/claude-sonnet-4.6",
    );
    const opencode = managedProviderRouting(
      routing,
      "opencode_local",
      "fixture-secret",
      "anthropic/claude-sonnet-4.6",
    );
    expect(opencode.config.model).toBe(
      "openrouter/anthropic/claude-sonnet-4.6",
    );
  });
  it("declares image input for OpenCode gateway models so attached images are readable", () => {
    const route = aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "chat", auth: "bearer", baseUrl: "https://gateway.example/v1" });
    const projected = managedProviderRouting(route, "opencode_local", "fixture-secret", "Daily-use");
    const cfg = JSON.parse(projected.env.OPENCODE_CONFIG_CONTENT!);
    expect(cfg.provider.paperclip.models["Daily-use"].modalities.input).toEqual(["text", "image"]);
  });
  it("projects Messages gateways to OpenCode through the Anthropic SDK so cache breakpoints apply", () => {
    for (const baseUrl of ["https://gateway.example/v1", "https://gateway.example"]) {
      const route = aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "messages", auth: "bearer", baseUrl });
      expect(isAiConnectionCompatible({ provider: "openai", method: "api_key", routing: route }, "opencode_local")).toBe(true);
      const projected = managedProviderRouting(route, "opencode_local", "fixture-secret", "Daily-use");
      const cfg = JSON.parse(projected.env.OPENCODE_CONFIG_CONTENT!);
      expect(cfg.provider.paperclip.npm).toBe("@ai-sdk/anthropic");
      expect(cfg.provider.paperclip.options.baseURL).toBe("https://gateway.example/v1");
      expect(cfg.provider.paperclip.options.headers).toEqual({ Authorization: "Bearer fixture-secret" });
      expect(projected.env.PAPERCLIP_AI_PROVIDER_URL).toBe("https://gateway.example/v1");
      expect(projected.config.model).toBe("paperclip/Daily-use");
    }
    const apiKey = aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "messages", auth: "api_key", baseUrl: "https://gateway.example/v1" });
    const cfg = JSON.parse(managedProviderRouting(apiKey, "opencode_local", "k", "m").env.OPENCODE_CONFIG_CONTENT!);
    expect(cfg.provider.paperclip.options.headers).toBeUndefined();
  });
  it("keeps Chat gateways on the OpenAI-compatible SDK for OpenCode", () => {
    const route = aiProviderRoutingSchema.parse({ kind: "gateway", protocol: "chat", auth: "bearer", baseUrl: "https://gateway.example/v1" });
    const cfg = JSON.parse(managedProviderRouting(route, "opencode_local", "k", "m").env.OPENCODE_CONFIG_CONTENT!);
    expect(cfg.provider.paperclip.npm).toBe("@ai-sdk/openai-compatible");
  });
  it("projects only a Bedrock API key and rejects general AWS access keys", () => {
    const routing = aiProviderRoutingSchema.parse({
      kind: "bedrock",
      protocol: "bedrock",
      auth: "bearer",
      region: "us-east-1",
    });
    const projected = managedProviderRouting(
      routing,
      "claude_local",
      "fixture-bedrock-key",
      "bedrock-model",
    );
    expect(projected.env).toMatchObject({
      CLAUDE_CODE_USE_BEDROCK: "1",
      AWS_REGION: "us-east-1",
      AWS_BEARER_TOKEN_BEDROCK: "fixture-bedrock-key",
      AWS_EC2_METADATA_DISABLED: "true",
    });
    expect(aiProviderRoutingSchema.safeParse({ ...routing, auth: "aws_credentials" }).success).toBe(false);
    for (const key of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) expect(projected.env).not.toHaveProperty(key);
  });
});
