window.__ModuleLoader__.load({
  id: 'dsh-worktree-row-icon',
  factory(require) {
    const React = require('react');
    const { IconGitBranchOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives');
    const h = React.createElement;

    const NS = 'worktreeRowIcon';
    const zh = { 'list.worktree': '在自己的工作树中' };
    const en = { 'list.worktree': 'In its own worktree' };
    const ja = { 'list.worktree': '専用のワークツリー内' };
    const es = { 'list.worktree': 'En su propio árbol de trabajo' };
    const fr = { 'list.worktree': 'Dans son propre arbre de travail' };
    const de = { 'list.worktree': 'Im eigenen Arbeitsbaum' };
    const ru = { 'list.worktree': 'В собственном рабочем дереве' };
    const pt = { 'list.worktree': 'Na sua própria árvore de trabalho' };

    const iconStyle = {
      display: 'inline-flex',
      flex: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      height: '20px',
      color: 'var(--dsw-alias-label-tertiary)',
      pointerEvents: 'none',
    };

    function WorktreeRowIcon({ sessionId, useSessions, t }) {
      const worktree = useSessions(state => state.byId[sessionId]?.projectionValues?.sessionWorktree ?? null);
      if (worktree === null) return null;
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
