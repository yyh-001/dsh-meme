/**
 * dsh-meme 客户端入口：注册样式、点图放大、聊天气泡增量装饰器、管理面板与快捷发图槽位。
 */
import React from 'react'
import { compareVersions } from '../shared/format.js'
import {
  SUPPORTED_LOCALES, TAG_EN, normalizeLocaleSetting, resolveLocale, tagDisplay, tagOptionLabel, createTranslator,
} from '../shared/i18n.js'
import { APP_BASE, absAppPath, detectAppBase, escapeCssUrl, cssUrl } from './app-base.js'
import {
  apiGet, apiPost, setMemeLayoutMode, getMemeLocale, setMemeLocale, subscribeMemeLocale,
  recentCaptionUrls, recordRecentCaption, syncRecentCaptionUrls,
} from './api.js'
import { STYLE_OWNER_ID, createOwnedStyle, PANEL_CSS, PICKER_CSS, ZOOM_CSS, LAYOUT_CSS } from './styles/index.js'
import { foldCaption, looseCaption, splitDescTokens, buildMemeIndex, buildMemeSearch, matchDesc } from './decorator/matcher.js'
import { installMemeZoom } from './decorator/zoom.js'
import { installMemeDecorator, dedupeMemeImages } from './decorator/observer.js'
import { makeMemeStore } from './picker/store.js'
import {
  RECENT_STORAGE_KEY, PINNED_STORAGE_KEY, PICKER_TAB_STORAGE_KEY, PICKER_TABS, RECENT_MAX,
  memeHistoryKey, normalizePickerTab, getPickerTab, setPickerTab,
  getRecentKeys, recordRecentMeme, getPinnedKeys, togglePinnedMeme, isPinnedMeme, clearHistoryCache,
} from './picker/history.js'
import {
  packOfUrl, pickerTagCounts, pickerFilter, nextGridIndex, computeGridColumns,
  fitPanelHeight, naturalPanelHeight,
  pickerHeightCap, topProbeHeight, fitResizeKey, panelVisibleTop, previewPosition,
  alignPreviewElement, liveCellRect, inKeepZone, uniqueKeys, createPickerLayoutController,
} from './picker/layout.js'
import {
  MEME_ATTACH_TYPES, MEME_ATTACH_MAX_BYTES, memeAttachmentName,
  memeAttachmentFile, attachMemeDraft, fetchMemeAttachment,
} from './picker/attach.js'
import { makeMemeButton } from './picker/MemeButton.js'
import { MemeBoardGate, MemeBoardBody, PickerGrid, HoverPreview } from './picker/MemeBoard.js'
import { MemePanel } from './panel/MemePanel.js'
import { useSettingAction } from './panel/hooks/useSettingAction.js'
import { useRemoteJobs } from './panel/hooks/useRemoteJobs.js'
import { BATCH_RECOGNIZE_CONCURRENCY, runWithConcurrency, useBatchUpload } from './panel/hooks/useBatchUpload.js'
import { PackHealthModal } from './panel/components/PackHealthModal.js'
import {
  imageCandidates, imageUrl, imageProvider, MemeRemoteImage, remoteImageOk, remoteImageBad,
} from './panel/components/RemoteImage.js'

export const inject = ['slots', 'workspaces']

export function apply(ctx) {
  const styleEl = createOwnedStyle(PANEL_CSS)
  ctx.effect(() => () => { styleEl.remove() }, 'dsh-expression-entry: styles')

  const pickerStyle = createOwnedStyle(PICKER_CSS)
  ctx.effect(() => () => { pickerStyle.remove() }, 'dsh-expression-entry: meme-picker styles')

  const zoomStyle = createOwnedStyle(ZOOM_CSS)
  ctx.effect(() => () => { zoomStyle.remove() }, 'dsh-expression-entry: zoom styles')

  const layoutStyle = createOwnedStyle(LAYOUT_CSS)
  ctx.effect(() => () => { layoutStyle.remove() }, 'dsh-expression-entry: meme layout styles')

  const disposeZoom = installMemeZoom()
  ctx.effect(() => () => { disposeZoom() }, 'dsh-expression-entry: zoom overlay')

  installMemeDecorator(ctx)

  const slots = ctx.get('slots')
  if (slots === undefined) return

  slots.inject('settings.section', () => slots.register(
    { name: 'settings.section', id: 'memes', order: 25, label: '表情包' },
    () => React.createElement(MemePanel, { ctx }),
  ))

  slots.inject('plugins.bundle.config', () => slots.register(
    { name: 'plugins.bundle.config', key: 'dsh-meme' },
    () => React.createElement(MemePanel, { ctx }),
  ))

  const store = makeMemeStore()
  const MemeButton = makeMemeButton(store)

  slots.inject('conversation.input.left', () => slots.register(
    { name: 'conversation.input.left', id: 'meme-picker', order: 5, label: '表情包' },
    () => React.createElement(MemeButton),
  ))

  slots.inject('conversation.input.overlay', () => slots.register(
    { name: 'conversation.input.overlay', id: 'meme-picker', order: 5, label: '表情包' },
    (props) => React.createElement(MemeBoardGate, {
      store,
      inputActions: props.inputActions,
      useInput: props.useInput,
      sessionId: props.sessionId,
      getConversation: () => ctx.get('conversation'),
    }),
  ))
}

// 辅助入口仅用于回归测试（node --test），宿主不消费
export const __test = {
  apiGet, apiPost,
  APP_BASE, absAppPath, detectAppBase, escapeCssUrl, cssUrl,
  SUPPORTED_LOCALES, TAG_EN, normalizeLocaleSetting, resolveLocale, tagDisplay, tagOptionLabel, createTranslator,
  getMemeLocale, setMemeLocale, subscribeMemeLocale,
  foldCaption, looseCaption, splitDescTokens, buildMemeIndex, buildMemeSearch, matchDesc, compareVersions,
  recentCaptionUrls, recordRecentCaption, syncRecentCaptionUrls, dedupeMemeImages,
  setMemeLayoutMode,
  createOwnedStyle, STYLE_OWNER_ID, installMemeZoom,
  RECENT_STORAGE_KEY, PINNED_STORAGE_KEY, PICKER_TAB_STORAGE_KEY, PICKER_TABS, RECENT_MAX,
  memeHistoryKey, normalizePickerTab, getPickerTab, setPickerTab,
  getRecentKeys, recordRecentMeme, getPinnedKeys, togglePinnedMeme, isPinnedMeme, clearHistoryCache,
  packOfUrl, pickerTagCounts, pickerFilter, nextGridIndex, computeGridColumns,
  fitPanelHeight, naturalPanelHeight,
  pickerHeightCap, topProbeHeight, fitResizeKey, panelVisibleTop, previewPosition,
  alignPreviewElement, liveCellRect, inKeepZone, uniqueKeys, createPickerLayoutController,
  MEME_ATTACH_TYPES, MEME_ATTACH_MAX_BYTES, memeAttachmentName, memeAttachmentFile, attachMemeDraft, fetchMemeAttachment,
  imageCandidates, imageUrl, imageProvider, MemeRemoteImage, remoteImageOk, remoteImageBad,
  MemeBoardGate, MemeBoardBody, PickerGrid, HoverPreview,
  useSettingAction, useRemoteJobs,
  BATCH_RECOGNIZE_CONCURRENCY, runWithConcurrency, useBatchUpload, PackHealthModal,
}
