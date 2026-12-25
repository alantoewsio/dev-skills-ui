// Ends a process group, at once: nothing in it has a write to finish. Not for
// Windows, which has no such groups (in-job.ts).
export const endGroup = (leader: number): void => {
  // Group 0 is this process's own.
  if (leader === 0) {
    return
  }

  try {
    process.kill(-leader, 'SIGKILL')
  } catch {
    // Already gone, or a program that leads no group.
  }
}
