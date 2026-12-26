import React from 'react';
import { ItemView, type WorkspaceLeaf } from 'obsidian';
import { createRoot, type Root } from 'react-dom/client';
import { useStore } from 'zustand';
import { PlayersView } from './PlayersView';
import { PLAYERS_VIEW_LABEL, PLAYERS_VIEW_TYPE, playersViewEnv } from './playersViewEnv';

function Pane({ moves }: { moves: number }): React.ReactElement {
  return <PlayersView env={useStore(playersViewEnv, (state) => state.env)} moves={moves} />;
}

/** The pane: what players see, beside the map or in a window of its own on another screen. */
export class PlayersViewPane extends ItemView {
  private root: Root | null = null;
  private moves = 0;
  private stopMoves: (() => void) | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.navigation = false;
  }

  getViewType(): string { return PLAYERS_VIEW_TYPE; }
  getDisplayText(): string { return PLAYERS_VIEW_LABEL; }
  override getIcon(): string { return 'monitor-play'; }

  override onOpen(): Promise<void> {
    this.contentEl.addClass('atlas-connect-view-pane');
    this.stopMoves = this.contentEl.onWindowMigrated(() => {
      this.moves += 1;
      this.render();
    });
    this.root = createRoot(this.contentEl);
    this.render();
    return Promise.resolve();
  }

  override onClose(): Promise<void> {
    this.stopMoves?.();
    this.stopMoves = null;
    this.root?.unmount();
    this.root = null;
    return Promise.resolve();
  }

  private render(): void { this.root?.render(<Pane moves={this.moves} />); }
}
