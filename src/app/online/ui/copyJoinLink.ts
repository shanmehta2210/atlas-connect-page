import { Notice } from 'obsidian';

export function copyJoinLink(url: string): void {
  void navigator.clipboard.writeText(url).then(
    () => new Notice('Join link copied'),
    () => new Notice('Could not copy the join link'),
  );
}
