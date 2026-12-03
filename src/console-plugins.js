const providers = {
  'life-core': '__loomLifeCoreManage',
  'daily-schedule': '__loomDailyScheduleManage',
  apartment: '__loomVirtualApartmentManage',
}

export function installedConsolePlugins() {
  return Object.fromEntries(Object.entries(providers).map(([key, provider]) =>
    [key, typeof globalThis[provider] === 'function']))
}

export async function manageConsolePlugin(key, sessionId, request) {
  const provider = Object.hasOwn(providers, key) ? globalThis[providers[key]] : undefined
  if (typeof provider !== 'function') return { installed: false }
  return { installed: true, data: await provider(sessionId, request) }
}
