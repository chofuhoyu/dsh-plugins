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

    const WINDOWS_STYLE = /^[A-Za-z]:[/\\]|^[/\\]{2}/;

    function comparablePath(value) {
      const normalized = WINDOWS_STYLE.test(value) ? value.replace(/\\/g, '/') : value;
      return normalized.replace(/\/+$/, '');
    }

    function isWithin(root, path) {
      if (typeof root !== 'string' || typeof path !== 'string' || root === '' || path === '') return false;
      const rootPath = comparablePath(root);
      const directory = comparablePath(path);
      if (rootPath === '') return false;
      if (WINDOWS_STYLE.test(root)) {
        const lowerRoot = rootPath.toLowerCase();
        const lowerDirectory = directory.toLowerCase();
        return lowerDirectory === lowerRoot || lowerDirectory.startsWith(`${lowerRoot}/`);
      }
      return directory === rootPath || directory.startsWith(`${rootPath}/`);
    }

    function coreInsideWorktree(values) {
      const cwd = values?.workingDirectory;
      if (typeof cwd !== 'string') return false;
      const created = values?.worktree;
      if (Array.isArray(created) && created.some(entry => isWithin(entry?.worktree?.path, cwd))) {
        return true;
      }
      return isWithin(values?.sessionWorktree?.path, cwd);
    }

    function WorktreeRowIcon({ sessionId, useSessions, t }) {
      const inside = useSessions(state => {
        const values = state.byId[sessionId]?.projectionValues;
        if (!values) return false;
        if (typeof values.worktreeRowIcon === 'boolean') return values.worktreeRowIcon;
        return coreInsideWorktree(values);
      });
      if (!inside) return null;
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
