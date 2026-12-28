export function transientStatus(status: number) {
  return status === 408 || (status >= 500 && status < 600)
}
