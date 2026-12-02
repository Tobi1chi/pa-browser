window.__ModuleLoader__.load({
  id: '@pa-browser/dsh',
  factory: require => {
    const { createElement: h } = require('react')
    const { modelRowsSlot, ModelRow, ownerRows, useOwnerForm } = require('@pa-ui/dsh')
    const id = 'pa-browser'
    const inject = ['slots', 'configForms']

    function apply(ctx) {
      const form = ctx.configForms.get(id)
      function BrowserModel({ groups, loading }) {
        const { value, disabled, error, write } = useOwnerForm(form)
        return h('div', null, h(ModelRow, {
          title: '浏览器', value: value?.model, groups, disabled: disabled || loading,
          fallback: '使用浏览器预设模型', onChange: model => write(['model'], model),
        }), error && h('p', { className: 'pa-error', role: 'alert' }, error))
      }
      ctx.effect(() => ownerRows(ctx, id, modelRowsSlot, BrowserModel, 20))
    }
    return { apply, inject }
  },
})
