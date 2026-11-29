/* История действий (отмена / повтор). Храним снимки сцены в виде JSON-строк:
   это просто, надёжно и автоматически сохраняет и объекты, и соединения. */
(function (Lab) {
  'use strict';

  class History {
    constructor(limit = 120) {
      this.limit = limit;
      this.undoStack = [];
      this.redoStack = [];
    }
    /** Запомнить состояние ДО изменения. */
    push(scene) {
      const snap = JSON.stringify(scene);
      if (this.undoStack[this.undoStack.length - 1] === snap) return;
      this.undoStack.push(snap);
      if (this.undoStack.length > this.limit) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    undo(current) {
      if (!this.undoStack.length) return null;
      this.redoStack.push(JSON.stringify(current));
      return JSON.parse(this.undoStack.pop());
    }
    redo(current) {
      if (!this.redoStack.length) return null;
      this.undoStack.push(JSON.stringify(current));
      return JSON.parse(this.redoStack.pop());
    }
    clear() {
      this.undoStack.length = 0;
      this.redoStack.length = 0;
    }
    get canUndo() { return this.undoStack.length > 0; }
    get canRedo() { return this.redoStack.length > 0; }
  }

  Lab.History = History;
})(window.Lab);
