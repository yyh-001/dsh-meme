/**
 * 输入框左侧 😊 快捷发图触发按钮。
 */
import React from 'react'
import { createTranslator, resolveLocale } from '../../shared/i18n.js'
import { getMemeLocale, subscribeMemeLocale } from '../api.js'

const SMILE_PATH = 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z'

export function makeMemeButton(store) {
  return function MemeButton() {
    const snap = React.useSyncExternalStore(store.subscribe, store.get)
    const localeSetting = React.useSyncExternalStore(subscribeMemeLocale, getMemeLocale)
    const label = createTranslator(resolveLocale(localeSetting))('picker.title')
    const open = !!(snap && snap.open)
    return React.createElement('button', {
      type: 'button',
      className: open ? 'meme-trigger active' : 'meme-trigger',
      title: label,
      'aria-label': label,
      'aria-expanded': open ? 'true' : 'false',
      onClick: (e) => {
        e.preventDefault()
        e.stopPropagation()
        store.toggle()
      },
    }, React.createElement('svg', { viewBox: '0 0 24 24', width: 20, height: 20, style: { display: 'block' } },
      React.createElement('path', { d: SMILE_PATH, fill: 'currentColor' }),
    ))
  }
}
