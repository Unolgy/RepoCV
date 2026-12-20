export interface LlmConfigMasked {
  provider_name: string;
  base_url: string;
  model: string;
  api_key_masked: string;
  has_api_key: boolean;
  timeout_seconds: number;
}

export interface GitProviderConfigMasked {
  username: string;
  token_masked: string;
  has_token: boolean;
  use_gh_cli: boolean;
}

export interface MaskedSettingsResponse {
  llm_text: LlmConfigMasked;
  llm_vision: LlmConfigMasked;
  git_github: GitProviderConfigMasked;
  git_gitee: GitProviderConfigMasked;
}

export interface ModelDetectResponse {
  section: string;
  ok: boolean;
  message: string;
  models: string[];
  current_model_found: boolean;
  latency_ms: number;
}
