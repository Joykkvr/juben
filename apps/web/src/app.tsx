import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { Redirect, Route, Switch, useLocation } from 'wouter'
import { Asker } from './components/ask.tsx'
import { Notice } from './components/notice.tsx'
import { Button } from './components/ui/button.tsx'
import { messageOf, queryClient, useMe } from './lib/api.ts'
import { MeContext } from './lib/me.ts'
import { usePreferences } from './lib/preferences.ts'
import { AiPage } from './pages/ai.tsx'
import { JoinPage, NotJoined, OwnerPage } from './pages/enter.tsx'
import { HostPage } from './pages/host.tsx'
import { MembersPage } from './pages/members.tsx'
import { ProjectsPage } from './pages/projects.tsx'
import { ScriptsPage } from './pages/scripts.tsx'
import { TrashPage } from './pages/trash.tsx'
import { WorksPage } from './pages/works.tsx'
import { ScriptPage } from './script/page.tsx'
import { UpgradePage } from './upgrade/page.tsx'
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

function SignedIn() {
  const me = useMe()
  // 曾经登录成功过就继续显示，中途连不上由各个页面自己提示。
  if (me.data) {
    const { role } = me.data.user
    return (
      <MeContext value={me.data}>
        <Switch>
          <Route path="/" component={ProjectsPage} />
          <Route path="/projects/:id">{({ id }) => <ScriptsPage key={id} projectId={id} />}</Route>
          <Route path="/scripts/:id">{({ id }) => <ScriptPage key={id} scriptId={id} />}</Route>
          <Route path="/works" component={WorksPage} />
          {role === 'admin' && <Route path="/members" component={MembersPage} />}
          {role === 'admin' && <Route path="/host" component={HostPage} />}
          {role === 'admin' && <Route path="/ai" component={AiPage} />}
          {role === 'admin' && <Route path="/upgrade" component={UpgradePage} />}
          {role !== 'viewer' && <Route path="/trash" component={TrashPage} />}
          <Route>
            <Redirect to="/" replace />
          </Route>
        </Switch>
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
