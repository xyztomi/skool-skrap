export function validProfile(name: string) {
  return /^[a-z0-9][a-z0-9_-]{0,39}$/.test(name)
}
