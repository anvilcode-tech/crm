/**
 * The public contract of the AnvilCRM frontend. A module UI (built in or a JSR package) exports `defineModule({...})` and imports nothing but this package:
 * the shell adds its routes under the cabinet, its sidebar entries and dashboard widgets, and its translations.
 *
 * The router and the data hooks are re-exported so that every module uses the shell's single copy of them.
 */
export { defineModule } from './module.ts'
export type { AdminPageSpec, AdminSpec, AnvilModule, Extension, ExtensionPlace, KindFilter, ModuleComponent, NavIcon, NavItem, RecordComponent, RecordProps, RouteSpec, SettingsPageSpec, Widget } from './module.ts'
export { RecordActions, RecordView, useExtensions } from './extensions.tsx'
export { useAdminCan } from './admin.ts'
export { api, apiBlob, ApiError, download, getToken, getWorkspaceId, setToken, setWorkspaceId } from './api.ts'
export type { ApiOptions } from './api.ts'
export { addTranslations, formatDate, formatNumber, getLang, LANGS, setLang, tr, useLang } from './i18n.ts'
export type { Dict, Lang } from './i18n.ts'
export { ShellContext, useCan, useShell } from './context.ts'
export type { CurrentWorkspace, Me, Shell, WorkspaceRef } from './context.ts'
export { RecordLink, RecordPicker, recordTarget, useRecord, useRecordKinds } from './records.tsx'
export type { RecordKindInfo, RecordRefValue, ResolvedRecord } from './records.tsx'
export { Button, buttonClass, Card, Empty, ErrorText, Field, Input, Page, Select, Stat, StatGrid, Table } from './ui.tsx'
export type { ButtonVariant, Column } from './ui.tsx'

export { Link, useNavigate, useParams } from '@tanstack/react-router'
export { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
