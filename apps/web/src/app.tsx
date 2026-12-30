import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { Redirect, Route, Switch, useLocation } from 'wouter'
import { Asker } from './components/ask.tsx'
import { NavBar } from './components/nav-bar.tsx'
import { Notice } from './components/notice.tsx'
import { Button } from './components/ui/button.tsx'
import { messageOf, queryClient, useMe } from './lib/api.ts'
import * as hrefs from './lib/hrefs.ts'
import { MeContext } from './lib/me.ts'
import { usePreferences } from './lib/preferences.ts'
import { JoinPage, NotJoined, OwnerPage } from './pages/enter.tsx'
import { MembersPage } from './pages/members.tsx'
import { ProjectsPage } from './pages/projects.tsx'
import { ScriptsPage } from './pages/scripts.tsx'
import { TrashPage } from './pages/trash.tsx'
import { WorksPage } from './pages/works.tsx'
import { ScriptPage } from './script/page.tsx'
import { AddProviderPage } from './settings/add-provider.tsx'
import { AgentPage } from './settings/agent.tsx'
import { GuidePage } from './settings/guide.tsx'
import { HostPage } from './settings/host.tsx'
import { useLastPlace } from './settings/layout.tsx'
import { PluginsPage } from './settings/plugins.tsx'
import { PreferencesPage } from './settings/preferences.tsx'
import { ProvidersPage } from './settings/providers.tsx'
import { RoutesPage } from './settings/routes.tsx'
import { UsagePage } from './settings/usage.tsx'
import { UpgradeProgress } from './upgrade/waiting.tsx'

export function App() {
  const theme = usePreferences((state) => state.theme)
  return (
    <QueryClientProvider client={queryClient}>
      <Entry />
      <Asker />
      <UpgradeProgress />
      {/* 弹窗开着时，外面的都不能点，提示条要能点。 */}
      <Toaster position="bottom-center" theme={theme} className="pointer-events-auto" />
    </QueryClientProvider>
  )
}

function Entry() {
  const [path] = useLocation()
  if (path === '/owner') return <OwnerPage />
  if (path === '/join') return <JoinPage />
  return <SignedIn />
}

/** 以前这几页的地址。主机更新以后，开着的旧页面会在原来的地址刷新，所以还要认得。 */
const MOVED: Record<string, string> = {
  '/host': hrefs.HOST_HREF,
  '/ai': hrefs.GUIDE_HREF,
  '/ai#feishu': hrefs.PLUGINS_HREF,
  '/upgrade': hrefs.UPDATES_HREF,
  '/settings/topics': hrefs.PLUGINS_HREF,
}

function SignedIn() {
  const me = useMe()
  useLastPlace()
  // 曾经登录成功过就继续显示，中途连不上由各个页面自己提示。
  if (me.data) {
    const { role } = me.data.user
    const isAdmin = role === 'admin'
    return (
      <MeContext value={me.data}>
        <div className="flex h-full flex-col">
          <NavBar />
          <Switch>
            <Route path="/" component={ProjectsPage} />
            <Route path="/projects/:id">{({ id }) => <ScriptsPage key={id} projectId={id} />}</Route>
            <Route path="/scripts/:id">{({ id }) => <ScriptPage key={id} scriptId={id} />}</Route>
            <Route path="/works" component={WorksPage} />
            {role !== 'viewer' && <Route path="/trash" component={TrashPage} />}
            {isAdmin && <Route path="/members" component={MembersPage} />}
            {isAdmin && <Route path={hrefs.PROVIDERS_HREF} component={ProvidersPage} />}
            {isAdmin && <Route path={hrefs.ADD_PROVIDER_HREF} component={AddProviderPage} />}
            {isAdmin && <Route path={hrefs.ROUTES_HREF} component={RoutesPage} />}
            {isAdmin && <Route path={hrefs.GUIDE_HREF} component={GuidePage} />}
            {role !== 'viewer' && <Route path={hrefs.USAGE_HREF} component={UsagePage} />}
            {isAdmin && <Route path={hrefs.HOST_HREF} component={HostPage} />}
            {isAdmin && <Route path={hrefs.AGENT_HREF} component={AgentPage} />}
            {isAdmin && <Route path={hrefs.PLUGINS_HREF} component={PluginsPage} />}
            <Route path={hrefs.PREFERENCES_HREF} component={PreferencesPage} />
            <Route path="/settings">
              <Redirect to={isAdmin ? hrefs.PROVIDERS_HREF : hrefs.PREFERENCES_HREF} replace />
            </Route>
            {isAdmin &&
              ['/host', '/ai', '/upgrade', '/settings/topics'].map((from) => (
                <Route key={from} path={from}>
                  <Redirect to={MOVED[from + location.hash] ?? MOVED[from]!} replace />
                </Route>
              ))}
            <Route>
              <Redirect to="/" replace />
            </Route>
          </Switch>
        </div>
      </MeContext>
    )
  }
  if (me.isPending) return <Notice title="正在打开…" />
  if (me.isError) {
    return (
      <Notice title="连不上主机">
        <p className="text-muted-foreground">{messageOf(me.error)}</p>
        <Button variant="primary" onClick={() => me.refetch()}>
          再试一次
        </Button>
      </Notice>
    )
  }
  return <NotJoined />
}
