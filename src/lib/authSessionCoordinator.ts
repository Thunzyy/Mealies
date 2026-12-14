/** Serializes secure-storage writes and invalidates work from older sessions. */
export class AuthSessionCoordinator {
  private generation = 0;
  private writes: Promise<void> = Promise.resolve();
  current() { return this.generation; }
  begin() { return ++this.generation; }
  isCurrent(generation: number) { return generation === this.generation; }

  write<T>(generation: number, action: () => Promise<T>): Promise<boolean> {
    const result = this.writes.then(async () => {
      if (!this.isCurrent(generation)) return false;
      await action();
      return this.isCurrent(generation);
    });
    this.writes = result.then(() => undefined, () => undefined);
    return result;
  }
}
