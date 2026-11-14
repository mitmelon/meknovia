import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy, GraduationCap, Plus, Send, UserMinus } from "lucide-react";
import type { ClassDetail, ClassSummary } from "@meknovia/shared";
import { api, ApiError } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { Badge, Button, EmptyState, IconButton, Skeleton } from "../components/ui.js";
import { useClasses } from "../features/classes/HandInToClass.js";


/** Classes you teach and classes you are in. Hand-in itself happens from a project's Review & feedback section. */
export function Classes() {
  const { classId } = useParams();
  return classId ? <ClassPage id={classId} /> : <ClassList />;
}

function Shell({ children, title, intro, back }: { children: React.ReactNode; title: string; intro: string; back?: boolean }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        {back && <Link to="/app/classes" className="mb-4 inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-primary"><ArrowLeft size={12} /> All classes</Link>}
        <div className="mb-8 flex items-center gap-3">
          <GraduationCap size={20} className="text-accent-text" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-text-secondary">{intro}</p>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function ClassList() {
  const qc = useQueryClient();
  const classes = useClasses();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const done = () => qc.invalidateQueries({ queryKey: ["classes"] });
  const create = useMutation({ mutationFn: () => api.post<ClassSummary>("/classes", { name }), onSuccess: () => (setName(""), done()) });
  const join = useMutation({ mutationFn: () => api.post<ClassSummary>("/classes/join", { code }), onSuccess: () => (setCode(""), done()) });
  return (
    <Shell title="Classes" intro="Teachers create a class and share its join code. Students join, then hand in a project from its Review & feedback section. The teacher marks a private copy and returns the feedback.">
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        <form className="rounded-xl border border-border-subtle bg-bg-panel p-4" onSubmit={(e) => (e.preventDefault(), name.trim() && create.mutate())}>
          <div className="mb-2 text-sm font-medium">Teach a class</div>
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Class name, e.g. Year 10 Electronics" aria-label="Class name" className="input h-9 flex-1 text-xs" />
            <Button size="sm" type="submit" disabled={!name.trim() || create.isPending}><Plus size={14} /> Create</Button>
          </div>
          {create.isError && <p role="alert" className="mt-2 text-xs text-error">{(create.error as ApiError).message}</p>}
        </form>
        <form className="rounded-xl border border-border-subtle bg-bg-panel p-4" onSubmit={(e) => (e.preventDefault(), code.trim() && join.mutate())}>
          <div className="mb-2 text-sm font-medium">Join a class</div>
          <div className="flex gap-2">
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Join code from your teacher" aria-label="Join code" maxLength={8} className="input h-9 flex-1 font-mono text-xs uppercase" />
            <Button size="sm" variant="secondary" type="submit" disabled={code.trim().length !== 8 || join.isPending}>Join</Button>
          </div>
          {join.isError && <p role="alert" className="mt-2 text-xs text-error">{(join.error as ApiError).message}</p>}
        </form>
      </div>
      {classes.isPending ? <Skeleton className="h-24" /> : classes.data?.length ? (
        <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-bg-panel">
          {classes.data.map((c) => (
            <li key={c.id}>
              <Link to={`/app/classes/${c.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-bg-elevated">
                <span className="font-medium">{c.name}</span>
                <Badge tone={c.role === "teacher" ? "accent" : "neutral"}>{c.role === "teacher" ? "you teach" : `with ${c.teacherName}`}</Badge>
                <span className="ml-auto text-xs text-text-muted">{c.students} student{c.students === 1 ? "" : "s"}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={GraduationCap} title="No classes yet">Create one to teach, or join with a code from your teacher.</EmptyState>
      )}
    </Shell>
  );
}

function ClassPage({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["class", id], queryFn: () => api.get<ClassDetail>(`/classes/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["class", id] });
  const ret = useMutation({ mutationFn: (sid: string) => api.post(`/classes/${id}/submissions/${sid}/return`), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (uid: string) => api.delete(`/classes/${id}/members/${uid}`), onSuccess: refresh });
  const [copied, setCopied] = useState(false);
  if (q.isPending) return <Shell title="Class" intro="" back><Skeleton className="h-40" /></Shell>;
  if (q.isError || !q.data) return <Shell title="Class not found" intro="It doesn't exist, or you're not in it." back><span /></Shell>;
  const c = q.data;
  const teacher = c.role === "teacher";
  return (
    <Shell title={c.name} intro={teacher ? "Students' hand-ins arrive here as private copies. Open one, mark it in Review & feedback, then return it." : `Taught by ${c.teacherName}. Hand in a project from its Review & feedback section.`} back>
      {teacher && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-bg-panel p-4 text-sm">
          <span className="text-text-secondary">Join code</span>
          <code aria-label="Join code" className="rounded bg-bg-elevated px-2 py-1 font-mono text-base tracking-widest">{c.joinCode}</code>
          <IconButton icon={Copy} label={copied ? "Copied" : "Copy join code"} onClick={() => void navigator.clipboard?.writeText(c.joinCode ?? "").then(() => setCopied(true))} />
          <span className="ml-auto text-xs text-text-muted">{c.students} student{c.students === 1 ? "" : "s"}</span>
        </div>
      )}
      <section aria-labelledby="subs-h" className="mb-8">
        <h2 id="subs-h" className="mb-3 text-sm font-semibold">{teacher ? "Hand-ins" : "Your hand-ins"}</h2>
        {c.submissions.length ? (
          <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-bg-panel text-sm">
            {c.submissions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="font-medium">{s.projectTitle}</span>
                {teacher && <span className="text-text-secondary">by {s.studentName}</span>}
                <span className="text-xs text-text-muted">{timeAgo(s.submittedAt)}</span>
                {s.returnedAt ? <Badge tone="success">returned {timeAgo(s.returnedAt)}</Badge> : <Badge tone="warning">waiting</Badge>}
                <div className="ml-auto flex gap-2">
                  {teacher && s.teacherProjectId && <Link to={`/app/projects/${s.teacherProjectId}`} className="text-xs text-accent-text hover:underline">Open copy</Link>}
                  {!teacher && s.sourceProjectId && <Link to={`/app/projects/${s.sourceProjectId}`} className="text-xs text-accent-text hover:underline">Open project</Link>}
                  {teacher && <Button size="xs" variant="secondary" disabled={ret.isPending} onClick={() => ret.mutate(s.id)}><Send size={12} /> {s.returnedAt ? "Return again" : "Return feedback"}</Button>}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Send} title="Nothing handed in yet">{teacher ? "Share the join code; students hand in from their project." : "Open a project, go to Review & feedback and choose this class."}</EmptyState>
        )}
        {ret.isError && <p role="alert" className="mt-2 text-xs text-error">{(ret.error as ApiError).message}</p>}
      </section>
      {teacher && (
        <section aria-labelledby="members-h">
          <h2 id="members-h" className="mb-3 text-sm font-semibold">Students</h2>
          {c.members.length ? (
            <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-bg-panel text-sm">
              {c.members.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-2">
                  <span>{m.name}</span>
                  <span className="text-xs text-text-muted">joined {timeAgo(m.joinedAt)}</span>
                  <IconButton icon={UserMinus} label={`Remove ${m.name}`} className="ml-auto" onClick={() => window.confirm(`Remove ${m.name} from the class? Their hand-ins stay here.`) && remove.mutate(m.id)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-text-muted">No students yet.</p>
          )}
        </section>
      )}
    </Shell>
  );
}
