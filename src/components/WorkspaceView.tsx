import { useCallback, useEffect, useState } from 'react';
import {
  fetchJobsAndWorkspace,
  planJobWorkflow,
  type CompiledPlaybook,
  type JobMilestone,
  type JobRolePack,
  type WorkspaceArtifact,
} from '../services/skydive';
import { ArrowRightIcon, CheckIcon, SparkIcon } from './Icons';

interface WorkspaceViewProps {
  playbooks: CompiledPlaybook[];
  onRunInDesktop: (goal: string) => void;
  onAwardXp: (amount: number) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WorkspaceView({ playbooks, onRunInDesktop, onAwardXp }: WorkspaceViewProps) {
  const [roles, setRoles] = useState<JobRolePack[]>([]);
  const [files, setFiles] = useState<WorkspaceArtifact[]>([]);
  const [goal, setGoal] = useState('');
  const [planning, setPlanning] = useState(false);
  const [planTitle, setPlanTitle] = useState('');
  const [milestones, setMilestones] = useState<JobMilestone[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    const data = await fetchJobsAndWorkspace();
    setRoles(data.roles || []);
    setFiles(data.files || []);
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handlePlan = async (customGoal?: string, roleName?: string) => {
    const text = (customGoal ?? goal).trim();
    if (!text || planning) return;
    setGoal(text);
    setPlanning(true);
    setError(null);
    try {
      const res = await planJobWorkflow({ goal: text, role: roleName });
      setPlanTitle(res.title || text);
      setMilestones(res.milestones || []);
      onAwardXp(15);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not plan workflow.');
    } finally {
      setPlanning(false);
    }
  };

  return (
    <div className="workspace-grid">
      {/* Left: Job Milestone Planner + Playbooks */}
      <section className="ws-col">
        <div className="ws-card">
          <div className="rail-card-head">
            <span className="section-label">LOCAL DOCUMENT &amp; JOB PLANNER</span>
            <span className="ws-pill">Open-Skydive Engine</span>
          </div>
          <h2 className="ws-title">Turn any goal into a step-by-step deliverable</h2>
          <p className="ws-sub">
            Generates spreadsheets, decks, reports, and HTML apps safely inside <code>agent_workspace/</code> without touching your original files.
          </p>

          <form
            className="ws-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handlePlan();
            }}
          >
            <input
              type="text"
              className="command-input"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g. Build an investor Q4 budget workbook with summary sheet"
            />
            <button type="submit" className="btn-primary-sm" disabled={planning || !goal.trim()}>
              <SparkIcon /> {planning ? 'Planning…' : 'Plan'}
            </button>
          </form>
          {error && <p className="micro-error">{error}</p>}

          {roles.length > 0 && (
            <div className="ws-roles">
              {roles.slice(0, 6).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="role-card"
                  onClick={() => void handlePlan(r.defaultGoal, r.role)}
                >
                  <strong>{r.role}</strong>
                  <span>{r.tagline}</span>
                </button>
              ))}
            </div>
          )}

          {milestones.length > 0 && (
            <div className="milestone-box">
              <div className="rail-card-head">
                <span className="section-label">{planTitle.toUpperCase()}</span>
                <button
                  type="button"
                  className="link-action"
                  onClick={() => onRunInDesktop(goal)}
                >
                  Run on Desktop <ArrowRightIcon />
                </button>
              </div>
              <ul className="milestone-list">
                {milestones.map((m, idx) => (
                  <li key={m.id || idx} className="milestone-row">
                    <span className="ms-num">{m.status === 'done' ? <CheckIcon /> : idx + 1}</span>
                    <div className="ms-copy">
                      <strong>{m.title}</strong>
                      <small>{m.tool}</small>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Saved Open-Skydive Playbooks */}
        <div className="ws-card">
          <div className="rail-card-head">
            <span className="section-label">SAVED PLAYBOOKS ({playbooks.length})</span>
          </div>
          {playbooks.length === 0 ? (
            <p className="trace-empty">
              Run a workflow in the <strong>Desktop</strong> tab and click <strong>Save Playbook</strong> to replay it in one click.
            </p>
          ) : (
            <div className="playbook-grid">
              {playbooks.map((pb) => (
                <button
                  key={pb.id}
                  type="button"
                  className="playbook-item"
                  onClick={() => onRunInDesktop(pb.goalTemplate)}
                >
                  <div>
                    <strong>{pb.title}</strong>
                    <small>{pb.description}</small>
                  </div>
                  <span className="pb-run">Run ↗</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Right: Generated Artifacts Browser */}
      <section className="ws-col">
        <div className="ws-card ws-card--fill">
          <div className="rail-card-head">
            <span className="section-label">AGENT WORKSPACE ({files.length})</span>
            <button type="button" className="link-action" onClick={() => void loadWorkspace()}>
              Refresh
            </button>
          </div>
          {files.length === 0 ? (
            <p className="trace-empty">
              No files yet. Ask your companion to <strong>“Code a Pomodoro timer”</strong> or run a local document job!
            </p>
          ) : (
            <ul className="artifact-list">
              {files.map((f) => (
                <li key={f.name} className="artifact-row">
                  <div className="artifact-info">
                    <strong>{f.name}</strong>
                    <span>{formatBytes(f.size)} · {new Date(f.mtime).toLocaleDateString()}</span>
                  </div>
                  <div className="artifact-actions">
                    <a href={f.previewUrl} target="_blank" rel="noreferrer" className="btn-ghost-xs">
                      Open ↗
                    </a>
                    <button
                      type="button"
                      className="btn-ghost-xs"
                      onClick={() => onRunInDesktop(`Inspect the file ${f.name} and help me review it on screen.`)}
                    >
                      Review
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
