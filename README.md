# FGCG Graphics Templates

## Try it first (demo mode)
Open `index.html` in Chrome or Edge. Everything is saved in that one browser only.
If something does not load from a double-clicked file, put it online (step 3) and test there.

## 1. Create the database (free)
1. Sign up at https://supabase.com and create a project.
2. SQL Editor > New query > paste all of `setup.sql` > Run. (Run this new version even if you ran the old one.)
3. Authentication > Sign In / Providers: keep "Allow new users to sign up" ON and turn "Confirm email" OFF.
   This lets you add team members from the site. An account with no role can do nothing extra.
4. Authentication > Users > Add user. Enter your email and a strong password (tick auto-confirm).
5. SQL Editor, run this with your email to make yourself the owner:

       insert into public.staff (user_id, email, role)
       select id, email, 'owner' from auth.users where email = 'you@example.com'
       on conflict (user_id) do update set role = 'owner';

## 2. Connect the site
Copy the Project URL and the publishable (or anon public) key into `config.js`.
That key is safe to publish. NEVER put the secret or service_role key there.

## 3. Put it online (GitHub + Vercel)
1. Push these files to a GitHub repository, with `index.html` at the top level.
2. On https://vercel.com choose Add New > Project and import the repository.
3. Framework preset: Other. Leave the build and output settings empty. Deploy.

Every later push to GitHub redeploys the site. Log in with "Admin login".
Send visitors the link from a template's "Copy link" button.

## Roles
- Owner: everything. Admin: templates, records, manages editors and viewers. Editor: creates and edits templates. Viewer: sees and exports records.
- Removing someone takes away their access. Their login still exists in Authentication > Users; delete it there if you wish.
- If someone forgets their password, remove their account in Authentication > Users and add them again from the Team page.

## Good to know
- "Link only" templates are not listed to visitors, but anyone who is given the link can forward it.
- Free Supabase: 500 MB database, 1 GB file storage, projects pause after 1 week without activity.
- Anyone with the link can submit entries, so someone could send junk. For a busy public site add a CAPTCHA.
- You are collecting people's names and photos. Tell them why, and delete records you no longer need
  (Nigeria's Data Protection Act applies to personal data).
- Background removal uses @imgly/background-removal, which is AGPL licensed. For a closed-source or
  commercial site, read its licence or buy one from IMG.LY.
- Deleting a template keeps its records. Old template picture files stay in storage until you remove them.
