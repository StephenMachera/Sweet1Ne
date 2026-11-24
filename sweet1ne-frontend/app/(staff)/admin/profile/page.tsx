"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { AdminLoading } from "@/components/admin/admin-loading";

const API_URL = process.env.NEXT_PUBLIC_API_URL!;

type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  picture_url: string | null;
  date_of_birth: string | null;
  address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  employment_type: string | null;
  shift_pattern: string | null;
  hire_date: string | null;
  national_insurance_number: string | null;
  right_to_work_verified: boolean;
  salary: number | null;
  pay_type: string | null;
  notes: string | null;
  role_name: string;
  branch_slug: string | null;
  can_edit_all: boolean;
};

type Draft = {
  full_name: string;
  email: string;
  phone: string;
  picture_url: string;
  date_of_birth: string;
  address: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  employment_type: string;
  shift_pattern: string;
  hire_date: string;
  national_insurance_number: string;
  right_to_work_verified: boolean;
  salary: string;
  pay_type: string;
  notes: string;
};

function toDraft(p: Profile): Draft {
  return {
    full_name: p.full_name ?? "",
    email: p.email,
    phone: p.phone ?? "",
    picture_url: p.picture_url ?? "",
    date_of_birth: p.date_of_birth ? String(p.date_of_birth).slice(0, 10) : "",
    address: p.address ?? "",
    emergency_contact_name: p.emergency_contact_name ?? "",
    emergency_contact_phone: p.emergency_contact_phone ?? "",
    employment_type: p.employment_type ?? "",
    shift_pattern: p.shift_pattern ?? "",
    hire_date: p.hire_date ? String(p.hire_date).slice(0, 10) : "",
    national_insurance_number: p.national_insurance_number ?? "",
    right_to_work_verified: p.right_to_work_verified,
    salary: p.salary != null ? String(p.salary) : "",
    pay_type: p.pay_type ?? "",
    notes: p.notes ?? "",
  };
}

function initialsOf(name: string, email: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length) return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  return (email[0] ?? "?").toUpperCase();
}

export default function AdminProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    apiFetch("/auth/me/profile")
      .then((p: Profile) => {
        setProfile(p);
        setDraft(toDraft(p));
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : "Couldn't load your profile."));
  }, []);

  if (loadError) {
    return (
      <>
        <h1>My profile</h1>
        <p className="in-error" role="alert">{loadError}</p>
      </>
    );
  }
  if (!profile || !draft) return <AdminLoading />;

  const all = profile.can_edit_all;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value });
  const blank = (v: string) => (v.trim() === "" ? null : v.trim());

  async function onPicture(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !draft) return;
    setUploading(true);
    setError(null);
    try {
      const {
        data: { session },
      } = await createClient().auth.getSession();
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_URL}/uploads/images?folder=staff`, {
        method: "POST",
        headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
        body: form,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail ?? "Upload failed.");
      }
      const { url } = await res.json();
      setDraft({ ...draft, picture_url: url });
      setSaved(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload that photo.");
    } finally {
      setUploading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const body: Record<string, unknown> = {
        full_name: draft.full_name,
        phone: blank(draft.phone),
        picture_url: blank(draft.picture_url),
        date_of_birth: blank(draft.date_of_birth),
        address: blank(draft.address),
        emergency_contact_name: blank(draft.emergency_contact_name),
        emergency_contact_phone: blank(draft.emergency_contact_phone),
      };
      if (all) {
        Object.assign(body, {
          email: draft.email,
          employment_type: blank(draft.employment_type),
          shift_pattern: blank(draft.shift_pattern),
          hire_date: draft.hire_date ? `${draft.hire_date}T00:00:00Z` : null,
          national_insurance_number: blank(draft.national_insurance_number),
          right_to_work_verified: draft.right_to_work_verified,
          salary: draft.salary.trim() === "" ? null : Number(draft.salary),
          pay_type: blank(draft.pay_type),
          notes: blank(draft.notes),
        });
      }
      const updated: Profile = await apiFetch("/auth/me/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setProfile(updated);
      setDraft(toDraft(updated));
      setSaved(true);
      // Let the corner circle pick up the new photo/name straight away.
      window.dispatchEvent(new Event("sweet1ne:me-changed"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your profile.");
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMessage(null);
    if (newPw.length < 8) return setPwMessage({ ok: false, text: "The new password needs at least 8 characters." });
    if (newPw !== confirmPw) return setPwMessage({ ok: false, text: "The two new passwords don't match." });
    setPwBusy(true);
    try {
      await apiFetch("/auth/me/password", {
        method: "POST",
        body: JSON.stringify({ current_password: currentPw, new_password: newPw }),
      });
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
      setPwMessage({ ok: true, text: "Password changed. Use the new one next time you sign in." });
    } catch (err) {
      setPwMessage({ ok: false, text: err instanceof Error ? err.message : "Couldn't change the password." });
    } finally {
      setPwBusy(false);
    }
  }

  const shownName = draft.full_name || profile.email;

  return (
    <>
      <h1>My profile</h1>
      <p className="admin-dek">
        {profile.role_name}
        {profile.branch_slug ? ` · ${profile.branch_slug}` : " · all branches"}. Change your details and password here.
      </p>

      <form onSubmit={save} className="admin-form" style={{ maxWidth: "46rem" }}>
        <section className="admin-card" style={{ marginBottom: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginBottom: "1rem" }}>
            <span className="admin-profile-circle" style={{ width: "4.5rem", height: "4.5rem", fontSize: "1.2rem" }}>
              {draft.picture_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={draft.picture_url} alt="" />
              ) : (
                initialsOf(draft.full_name, profile.email)
              )}
            </span>
            <div>
              <p style={{ margin: 0, fontWeight: 600 }}>{shownName}</p>
              <p className="admin-dek" style={{ margin: "0.15rem 0 0.5rem" }}>{profile.email}</p>
              <label style={{ display: "inline-block", cursor: "pointer" }} className="admin-edit">
                {uploading ? "Uploading…" : "Change photo"}
                <input type="file" accept="image/*" hidden onChange={onPicture} disabled={uploading} />
              </label>
              {draft.picture_url && (
                <button type="button" className="admin-edit" style={{ marginLeft: "0.5rem" }} onClick={() => set("picture_url", "")}>
                  Remove
                </button>
              )}
            </div>
          </div>

          <label>
            Name
            <input required value={draft.full_name} onChange={(e) => set("full_name", e.target.value)} />
          </label>
          <label>
            Sign-in email
            <input
              type="email"
              required
              readOnly={!all}
              value={draft.email}
              onChange={(e) => set("email", e.target.value)}
            />
          </label>
          {all && draft.email.trim().toLowerCase() !== profile.email.toLowerCase() && (
            <p className="admin-dek">You will sign in with the new email from now on.</p>
          )}
          <div className="admin-row">
            <label>
              Phone
              <input value={draft.phone} onChange={(e) => set("phone", e.target.value)} />
            </label>
            <label>
              Date of birth
              <input type="date" value={draft.date_of_birth} onChange={(e) => set("date_of_birth", e.target.value)} />
            </label>
          </div>
          <label>
            Address
            <input value={draft.address} onChange={(e) => set("address", e.target.value)} />
          </label>
        </section>

        <section className="admin-card" style={{ marginBottom: "1rem" }}>
          <h2>Emergency contact</h2>
          <div className="admin-row">
            <label>
              Name
              <input value={draft.emergency_contact_name} onChange={(e) => set("emergency_contact_name", e.target.value)} />
            </label>
            <label>
              Phone
              <input value={draft.emergency_contact_phone} onChange={(e) => set("emergency_contact_phone", e.target.value)} />
            </label>
          </div>
        </section>

        {all && (
          <section className="admin-card" style={{ marginBottom: "1rem" }}>
            <h2>Employment and pay</h2>
            <div className="admin-row">
              <label>
                Employment type
                <select value={draft.employment_type} onChange={(e) => set("employment_type", e.target.value)}>
                  <option value="">Not set</option>
                  <option value="full_time">Full time</option>
                  <option value="part_time">Part time</option>
                  <option value="casual">Casual</option>
                  <option value="zero_hours">Zero hours</option>
                </select>
              </label>
              <label>
                Hire date
                <input type="date" value={draft.hire_date} onChange={(e) => set("hire_date", e.target.value)} />
              </label>
            </div>
            <label>
              Shift pattern
              <input value={draft.shift_pattern} onChange={(e) => set("shift_pattern", e.target.value)} />
            </label>
            <div className="admin-row">
              <label>
                Salary
                <input type="number" min="0" step="0.01" value={draft.salary} onChange={(e) => set("salary", e.target.value)} />
              </label>
              <label>
                Pay type
                <select value={draft.pay_type} onChange={(e) => set("pay_type", e.target.value)}>
                  <option value="">Not set</option>
                  <option value="hourly">Hourly</option>
                  <option value="annual">Annual</option>
                </select>
              </label>
            </div>
            <label>
              National insurance number
              <input value={draft.national_insurance_number} onChange={(e) => set("national_insurance_number", e.target.value)} />
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.right_to_work_verified}
                onChange={(e) => set("right_to_work_verified", e.target.checked)}
              />
              Right to work verified
            </label>
            <label>
              Notes
              <textarea value={draft.notes} onChange={(e) => set("notes", e.target.value)} />
            </label>
          </section>
        )}

        {error && <p className="in-error" role="alert">{error}</p>}
        {saved && <p className="in-ok">Saved.</p>}
        <p className="admin-row-acts">
          <button type="submit" className="admin-book" disabled={saving || uploading}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </p>
      </form>

      <form onSubmit={changePassword} className="admin-form" style={{ maxWidth: "46rem", marginTop: "1.5rem" }}>
        <section className="admin-card">
          <h2>Change password</h2>
          <label>
            Current password
            <input type="password" autoComplete="current-password" required value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
          </label>
          <div className="admin-row">
            <label>
              New password
              <input type="password" autoComplete="new-password" required minLength={8} value={newPw} onChange={(e) => setNewPw(e.target.value)} />
            </label>
            <label>
              Repeat new password
              <input type="password" autoComplete="new-password" required minLength={8} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
            </label>
          </div>
          {pwMessage && (
            <p className={pwMessage.ok ? "in-ok" : "in-error"} role={pwMessage.ok ? undefined : "alert"}>
              {pwMessage.text}
            </p>
          )}
          <p className="admin-row-acts">
            <button type="submit" className="admin-book" disabled={pwBusy}>
              {pwBusy ? "Changing…" : "Change password"}
            </button>
          </p>
        </section>
      </form>
    </>
  );
}
