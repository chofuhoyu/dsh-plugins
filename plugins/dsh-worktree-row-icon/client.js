window.__ModuleLoader__.load({
  id: 'dsh-worktree-row-icon',
  factory(require) {
    const React = require('react');
    const { IconGitBranchOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives');
    const h = React.createElement;

    const NS = 'worktreeRowIcon';
    const zh = { 'list.worktree': '使用过工作树' };
    const en = { 'list.worktree': 'Used a worktree' };
    const ja = { 'list.worktree': 'ワークツリーを使用したことがあります' };
    const es = { 'list.worktree': 'Ha usado un árbol de trabajo' };
    const fr = { 'list.worktree': 'A utilisé un arbre de travail' };
    const de = { 'list.worktree': 'Hat einen Arbeitsbaum verwendet' };
    const ru = { 'list.worktree': 'Использовал рабочее дерево' };
    const pt = { 'list.worktree': 'Usou uma árvore de trabalho' };
    const SESSION_FACTS_PATH = 'api/worktree-row-icon';

    const iconStyle = {
      display: 'inline-flex',
      flex: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      height: '20px',
      color: 'var(--dsw-alias-label-tertiary)',
      pointerEvents: 'none',
    };

    function coreHasWorktree(values) {
      const created = values?.worktree;
      if (Array.isArray(created) && created.length > 0) return true;
      return values?.sessionWorktree != null;
    }

    let sessionFacts = new Set();
    let sessionFactsPromise;
    const sessionFactListeners = new Set();

    function publishSessionFacts(ids) {
      sessionFacts = new Set(ids);
      for (const listener of sessionFactListeners) listener();
    }

    function loadSessionFacts() {
      if (sessionFactsPromise !== undefined) return sessionFactsPromise;
      if (typeof fetch !== 'function') {
        sessionFactsPromise = Promise.resolve();
        return sessionFactsPromise;
      }
      sessionFactsPromise = Promise.resolve()
        .then(() => fetch(SESSION_FACTS_PATH, { cache: 'no-store' }))
        .then(response => response.ok ? response.json() : null)
        .then(body => {
          if (Array.isArray(body?.sessions)) {
            publishSessionFacts(body.sessions.filter(id => typeof id === 'string'));
          }
        })
        .catch(() => {});
      return sessionFactsPromise;
    }

    function useSessionFacts() {
      return React.useSyncExternalStore(
        listener => {
          sessionFactListeners.add(listener);
          return () => sessionFactListeners.delete(listener);
        },
        () => sessionFacts,
      );
    }

    function WorktreeRowIcon({ sessionId, useSessions, t }) {
      const facts = useSessionFacts();
      const listed = useSessions(state => {
        const values = state.byId[sessionId]?.projectionValues;
        if (!values) return null;
        if (typeof values.worktreeRowIcon === 'boolean') return values.worktreeRowIcon;
        return coreHasWorktree(values) ? true : null;
      });
      if ((listed ?? facts.has(sessionId)) !== true) return null;
      return h(
        'span',
        {
          role: 'img',
          'aria-label': t('list.worktree'),
          'data-worktree-row-icon': '',
          style: iconStyle,
        },
        h(IconGitBranchOutlineRegular, { size: 13 }),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        void loadSessionFacts();
        ctx.effect(
          () => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }),
          'worktree-row-icon: dictionaries',
        );
        ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
          name: 'sidebar.session.row.trailing',
          id: 'worktree-row-icon.row',
          order: 5,
          locale: NS,
        }, WorktreeRowIcon));
      },
    };
  },
});
