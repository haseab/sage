// Process-local Codex overrides for Sage. These never write the user's config.
// Confirmed by fixed-prompt, fixed-model context isolation experiments.
export const TUTOR_RUNTIME_PROFILE='tutor-only-v1';
export const TUTOR_RUNTIME_CONFIG:Record<string,boolean|number|string>={
 'features.apps':false,
 'features.plugins':false,
 'features.remote_plugin':false,
 'features.memories':false,
 'project_doc_max_bytes':0,
 'skills.include_instructions':false,
 'skills.bundled.enabled':false,
 'skills.max_context_tokens':1,
 'features.shell_tool':false,
 'features.multi_agent':false,
 'features.view_image':false,
 'features.browser_use':false,
 'features.computer_use':false,
 'features.image_generation':false,
 'features.goals':false,
 'features.sleep_tool':false,
 'web_search':'disabled',
 'include_environment_context':false,
 'include_environment_context_time':false,
 'include_permissions_instructions':false,
 'include_collaboration_mode_instructions':false,
 'include_apps_instructions':false,
 'developer_instructions':'',
};
export function tutorRuntimeArguments(){return Object.entries(TUTOR_RUNTIME_CONFIG).flatMap(([key,value])=>['-c',`${key}=${JSON.stringify(value)}`]);}
export function disabledMcpConfig(config:Record<string,unknown>){const servers=config.mcp_servers;return {mcp_servers:Object.fromEntries(servers&&typeof servers==='object'?Object.keys(servers).map(name=>[name,{enabled:false as const}]):[])};}
