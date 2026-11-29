import { getTranslations } from 'next-intl/server';
import { PageHeader, SectionTitle } from '@/components/tend/page-header';
import { PreferencesForm } from '@/components/shell/preferences-form';
import { CentreOptions, ClassConsents, MentorRules } from '@/components/settings/centre-settings';
import { getSession } from '@/lib/auth/session';
import { toLocale } from '@/i18n/routing';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';
import { YourData } from '../../(account)/preferences/your-data';
import { TwoStep } from '@/components/shell/two-step';

export const generateMetadata = pageTitle('settings');

export default async function SettingsPage() {
  const s = (await getSession())!;
  const t = await getTranslations('prefs');
  const tc = await getTranslations('centreSettings');
  const td = await getTranslations('yourData');
  const centreId = s.memberships.find((m) => m.role === 'leader')?.centre_id ?? null;
  const supabase = await createClient();
  const [{ data: centre }, { data: classes }, { data: mentorRows }, { data: educatorRows }, { data: rules }] = centreId
    ? await Promise.all([
        supabase.from('centre').select('true_lens, delete_media_on_approval').eq('id', centreId).single(),
        supabase.from('class').select('id, name, level, parental_media_consent, ambient_audio_consent').eq('centre_id', centreId).order('name'),
        supabase.from('membership').select('user_id, user:user_id(full_name)').eq('centre_id', centreId).eq('role', 'mentor'),
        supabase.from('educator_profile').select('user_id, user:user_id(full_name)').eq('centre_id', centreId),
        supabase.from('mentor_rule').select('mentor_id, educator_ids').eq('centre_id', centreId),
      ])
    : [{ data: null }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const name = (r: { user: unknown }) => (r.user as { full_name: string } | null)?.full_name ?? '—';
  const educators = ((educatorRows ?? []) as { user_id: string; user: unknown }[]).map((e) => ({ id: e.user_id, name: name(e) })).sort((a, b) => a.name.localeCompare(b.name));
  const mentors = ((mentorRows ?? []) as { user_id: string; user: unknown }[]).map((m) => ({
    id: m.user_id,
    name: name(m),
    allowed: ((rules ?? []) as { mentor_id: string; educator_ids: string[] }[]).find((r) => r.mentor_id === m.user_id)?.educator_ids ?? [],
  }));

  return (
    <>
      <PageHeader dateline={t('settingsTitle')} title={t('dateline')} />
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="grid content-start gap-6">
          <PreferencesForm locale={toLocale(s.profile.locale)} textScale={s.profile.text_scale} peerMatch={null} />
          <section className="tend-card max-w-xl p-5" aria-labelledby="your-data">
            <h2 id="your-data" className="mb-2 font-semibold">{td('title')}</h2>
            <YourData />
          </section>
          <TwoStep memberships={s.memberships} back="/settings" />
        </div>
        {centreId && (
          <div className="grid content-start gap-6">
            <section className="tend-card p-5" aria-labelledby="centre-options">
              <SectionTitle id="centre-options">{tc('centreTitle')}</SectionTitle>
              <CentreOptions trueLens={!!centre?.true_lens} deleteMediaOnApproval={!!centre?.delete_media_on_approval} />
            </section>
            <section className="tend-card p-5" aria-labelledby="consents">
              <SectionTitle id="consents">{tc('consentTitle')}</SectionTitle>
              <ClassConsents classes={(classes ?? []).map((c) => ({ id: c.id, name: c.name, level: c.level, media: c.parental_media_consent, ambient: c.ambient_audio_consent }))} />
            </section>
            <section className="tend-card p-5" aria-labelledby="mentors">
              <SectionTitle id="mentors">{tc('mentorTitle')}</SectionTitle>
              <MentorRules mentors={mentors} educators={educators} />
            </section>
          </div>
        )}
      </div>
    </>
  );
}
