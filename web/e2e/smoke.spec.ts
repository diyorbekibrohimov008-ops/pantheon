import { test, expect, type Cookie } from '@playwright/test';

test.describe('Pantheon reading room smoke tests', () => {
  let authCookies: Cookie[] = [];

  async function ensureSignedIn(page: import('@playwright/test').Page) {
    if (authCookies.length > 0) {
      await page.context().addCookies(authCookies);
      return;
    }
    await page.goto('/login');
    await page.fill('#pantheon-password', 'test-password');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/$/);
    authCookies = await page.context().cookies();
  }

  test('login -> centered home with multi-thousand quote pool, collapsible sidebar, and Library shows all 11 field sections', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);

    await page.fill('#pantheon-password', 'test-password');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/$/);
    authCookies = await page.context().cookies();

    // Centered New Chat home displays a quote + author from the expanded primary-source pool
    const quoteText = page.getByTestId('home-hero-heading');
    const quoteAuthor = page.getByTestId('home-quote-author');
    await expect(quoteText).toBeVisible();
    await expect(quoteAuthor).toContainText(/^— /);

    // Verify /api/quotes serves thousands of distinct lines across all 130 personas
    const qRes = await page.request.get('/api/quotes');
    expect(qRes.status()).toBe(200);
    const qData = (await qRes.json()) as { personaId: string; text: string }[];
    expect(qData.length).toBeGreaterThan(1500);
    expect(new Set(qData.map((q) => q.personaId)).size).toBe(130);

    // Collapsible sidebar via Pantheon logo
    const sidebar = page.getByTestId('pantheon-sidebar');
    await expect(sidebar).toHaveAttribute('data-state', 'expanded');
    await page.getByTestId('sidebar-logo-toggle').click();
    await expect(sidebar).toHaveAttribute('data-state', 'collapsed');
    await page.getByTestId('sidebar-logo-toggle').click();
    await expect(sidebar).toHaveAttribute('data-state', 'expanded');

    // Navigate to Library via sidebar -> all 11 discipline sections present
    await page.getByTestId('nav-library').click();
    await expect(page).toHaveURL(/\/library/);
    const sections = page.locator('[data-testid^="field-section-"]');
    await expect(sections).toHaveCount(11);
  });

  test('ask anyone from home -> start New chat -> click existing chat row to re-enter session', async ({
    page,
  }) => {
    await ensureSignedIn(page);

    await page.goto('/?backend=fake');
    await page.fill('textarea', 'What would Machiavelli say about hiring mercenaries?');
    await page.getByTestId('composer-submit-btn').click();

    await expect(page).toHaveURL(/\/c\//);
    const chatUrl = page.url().split('?')[0];
    const reply = page.locator('[data-testid="assistant-message"]').first();
    await expect(reply).toBeVisible({ timeout: 15_000 });
    await expect(reply).toContainText('Machiavelli');

    // Chat 1 sidebar title must be a short summary ("Hiring Mercenaries"), NOT the whole raw question
    const chat1Item = page.locator('[data-testid^="chat-item-"]').filter({ hasText: 'Hiring Mercenaries' }).first();
    await expect(chat1Item).toBeVisible();
    await expect(chat1Item).not.toContainText('What would Machiavelli say');

    // Start a new chat (Chat 2)
    await page.getByTestId('nav-new-chat').click();
    await expect(page).toHaveURL(/\/(\?backend=fake)?$/);
    await page.fill('textarea', 'Ask Seneca about staying calm under pressure');
    await page.getByTestId('composer-submit-btn').click();
    await expect(page).toHaveURL(/\/c\//);
    const chat2Url = page.url().split('?')[0];
    await expect(page.locator('[data-testid="assistant-message"]').first()).toContainText('Seneca', {
      timeout: 15_000,
    });

    // Click Chat 1 in the sidebar directly from inside Chat 2 -> must navigate straight into Chat 1
    const box = await chat1Item.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + 80, box!.y + box!.height / 2);

    await expect(page).toHaveURL(new RegExp(chatUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await expect(page.locator('[data-testid="assistant-message"]').first()).toContainText('Machiavelli');

    // Click Chat 2 in the sidebar directly from inside Chat 1 -> must navigate straight back into Chat 2
    const chat2Item = page.locator('[data-testid^="chat-item-"]').filter({ hasText: 'Staying Calm' }).first();
    await chat2Item.locator('a').click();
    await expect(page).toHaveURL(new RegExp(chat2Url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await expect(page.locator('[data-testid="assistant-message"]').first()).toContainText('Seneca');
  });

  test('library persona card -> fixed conversation header', async ({ page }) => {
    await ensureSignedIn(page);

    await page.goto('/library?backend=fake');
    await page.locator('[data-testid="persona-card-seneca"]').first().click();

    await expect(page).toHaveURL(/\/c\//);
    await expect(page.locator('[data-testid="conversation-header"]')).toContainText('Seneca');
  });

  test('unauthenticated /library/machiavelli/meta.json and /api/archive requests return 401', async ({
    request,
  }) => {
    const libRes = await request.get('/library/machiavelli/meta.json');
    expect(libRes.status()).toBe(401);
    const archRes = await request.get('/api/archive');
    expect(archRes.status()).toBe(401);
  });

  test('offline library manager lists built libraries after login', async ({ page }) => {
    await ensureSignedIn(page);

    await page.goto('/offline');
    await expect(page.getByRole('heading', { name: /Libraries on this device/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Download all libraries/i })).toBeVisible();
  });

  test('theme toggle, + file attach, edit question, search/rename, delete confirmation, and permanent archive restore', async ({
    page,
  }) => {
    await ensureSignedIn(page);
    await page.goto('/');

    // 1. Theme toggle in sidebar header: dark -> light -> persists
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const toggle = page.getByTestId('theme-toggle');
    await expect(toggle).toHaveAttribute('aria-label', /light mode/i);
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(toggle).toHaveAttribute('aria-label', /dark mode/i);

    // 2. Open Seneca from Library, attach a local file with +, and send Q1 + Q2
    await page.goto('/library?backend=fake');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.locator('[data-testid="persona-card-seneca"]').first().click();
    await expect(page).toHaveURL(/\/c\//);

    await page.getByTestId('composer-file-input').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('My primary worry is wasting time on trivial quarrels.'),
    });
    await expect(page.getByTestId('composer-attachments')).toContainText('notes.txt');

    await page.fill('textarea', 'First question about time');
    await page.getByTestId('composer-submit-btn').click();
    await expect(page.getByTestId('assistant-message')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByTestId('user-message').first()).toContainText('notes.txt');

    await page.fill('textarea', 'Second question about anger');
    await page.getByTestId('composer-submit-btn').click();
    await expect(page.getByTestId('assistant-message')).toHaveCount(2, { timeout: 10_000 });

    // 3. Edit Q1 -> prunes Q2+A2 and restarts from edited Q1
    await page.getByTestId('edit-question-btn').first().click({ force: true });
    await page.getByTestId('edit-question-input').fill('Edited first question about stoic calm');
    await page.getByTestId('save-edit-question-btn').click();
    await expect(page.getByTestId('user-message')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByTestId('assistant-message')).toHaveCount(1, { timeout: 10_000 });

    // 4. Rename chat in sidebar and confirm persistence after reload
    const renameBtn = page.locator('[data-testid^="rename-chat-btn-"]').first();
    await renameBtn.click({ force: true });
    await page.getByTestId('rename-chat-input').fill('Stoic Calm Study');
    await page.getByTestId('rename-chat-input').press('Enter');
    await expect(page.getByTestId('sidebar-chats-list')).toContainText('Stoic Calm Study');

    await page.reload();
    await expect(page.getByTestId('sidebar-chats-list')).toContainText('Stoic Calm Study');

    // 5. Search chats in sidebar
    await page.getByTestId('search-chats-btn').click();
    const searchInput = page.getByTestId('search-chats-input');
    await searchInput.fill('Stoic Calm');
    await expect(page.getByTestId('sidebar-chats-list')).toContainText('Stoic Calm Study');
    await searchInput.fill('zzz-no-match-xyz');
    await expect(page.getByTestId('sidebar-chats-list')).toContainText('No matching chats.');
    await searchInput.fill('');

    // 6. Delete active chat -> asks confirmation first! Cancel keeps chat, Confirm removes from sidebar
    const deleteBtn = page.locator('[data-testid^="delete-chat-btn-"]').first();
    await deleteBtn.click({ force: true });
    await expect(page.getByTestId('delete-chat-modal')).toBeVisible();
    await page.getByTestId('cancel-delete-chat-btn').click();
    await expect(page.getByTestId('delete-chat-modal')).toBeHidden();
    await expect(page.getByTestId('sidebar-chats-list')).toContainText('Stoic Calm Study');

    await deleteBtn.click({ force: true });
    await expect(page.getByTestId('delete-chat-modal')).toBeVisible();
    await page.getByTestId('confirm-delete-chat-btn').click();
    await expect(page).toHaveURL(/\/(\?backend=fake)?$/);
    await expect(page.getByTestId('sidebar-chats-list')).not.toContainText('Stoic Calm Study');

    // 7. Permanent local archive in Settings STILL holds the deleted chat and can Restore it
    await page.getByTestId('nav-settings').click();
    await expect(page).toHaveURL(/\/settings/);
    const archiveSection = page.getByTestId('permanent-archive-section');
    await expect(archiveSection).toContainText('Stoic Calm Study');
    await expect(archiveSection).toContainText('Deleted from sidebar');

    await page.locator('[data-testid^="restore-archived-chat-"]').first().click();
    await expect(page.getByTestId('sidebar-chats-list')).toContainText('Stoic Calm Study', {
      timeout: 5_000,
    });

    // 8. Toggle back to dark mode
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('discussion room: dynamic auto-panel, live multi-speaker round, @mention, another round, invite/remove, and 50/50 split sidebar', async ({
    page,
  }) => {
    await ensureSignedIn(page);

    await page.goto('/?backend=fake');

    // Verify 50/50 split sidebar directly below Settings
    const roomsList = page.getByTestId('sidebar-rooms-list');
    const soloList = page.getByTestId('sidebar-solo-list');
    await expect(roomsList).toBeVisible();
    await expect(soloList).toBeVisible();
    const roomsBox = await roomsList.boundingBox();
    const soloBox = await soloList.boundingBox();
    expect(roomsBox).not.toBeNull();
    expect(soloBox).not.toBeNull();
    expect(roomsBox!.height).toBeGreaterThan(120);
    expect(Math.abs(roomsBox!.height - soloBox!.height)).toBeLessThan(12);

    // Switch Home composer to Discussion Room and ask a question (auto-panel)
    await page.getByTestId('mode-room-btn').click();
    await expect(page.getByTestId('room-picker-btn')).toContainText('Auto-select best minds');

    await page.fill(
      'textarea',
      'Should rulers prioritize power, strategy, virtue, or philosophy?',
    );
    await page.getByTestId('composer-submit-btn').click();

    await expect(page).toHaveURL(/\/c\//);
    await expect(page.getByTestId('room-roster-bar')).toBeVisible({ timeout: 15_000 });

    // Wait for the entire dynamic auto-panel round to finish streaming (no 3-person cap)
    await expect(async () => {
      const chipCount = await page.locator('[data-testid^="roster-chip-"]').count();
      const msgCount = await page.getByTestId('assistant-message').count();
      expect(chipCount).toBeGreaterThanOrEqual(3);
      expect(msgCount).toBe(chipCount);
      await expect(page.getByTestId('composer-submit-btn')).toBeVisible();
    }).toPass({ timeout: 25_000 });

    const initialAssistantCount = await page.getByTestId('assistant-message').count();
    const initialChipCount = await page.locator('[data-testid^="roster-chip-"]').count();
    expect(initialChipCount).toBeGreaterThanOrEqual(3);

    // Room appears in Discussion Rooms sidebar section, NOT Solo Chats
    await expect(roomsList.locator('[data-testid^="chat-item-"]').first()).toBeVisible();

    // Voice button is cleanly disabled in Discussion Room mode
    await expect(page.getByTestId('voice-toggle-btn')).toBeDisabled();

    // @Mention an explicit thinker (auto-invites if unseated, or targets if seated) -> exactly +1 reply
    await page.fill('textarea', '@Seneca how do you answer the table?');
    await page.getByTestId('composer-submit-btn').click();
    await expect(page.getByTestId('assistant-message')).toHaveCount(initialAssistantCount + 1, {
      timeout: 15_000,
    });
    await expect(page.getByTestId('roster-chip-seneca')).toBeVisible();

    // Another round triggers autonomous debate without adding a user message
    const userCountBefore = await page.getByTestId('user-message').count();
    const assistantBeforeAnother = await page.getByTestId('assistant-message').count();
    const seatsNow = await page.locator('[data-testid^="roster-chip-"]').count();

    await page.getByTestId('room-another-round-btn').click();
    await expect(page.getByTestId('assistant-message')).toHaveCount(
      assistantBeforeAnother + seatsNow,
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('user-message')).toHaveCount(userCountBefore);

    // + Invite and x Remove thinker dynamically
    await page.getByTestId('room-invite-btn').click();
    await expect(page.getByTestId('room-invite-popover')).toBeVisible();
    await page.getByTestId('room-invite-search').fill('Ibn Sina');
    const avicennaOpt = page.getByTestId('invite-option-ibn-sina');
    if (await avicennaOpt.isVisible()) {
      await avicennaOpt.click();
      await page.getByTestId('room-invite-add-only').click();
      await expect(page.getByTestId('roster-chip-ibn-sina')).toBeVisible();
      await page.getByTestId('roster-remove-ibn-sina').click();
      await expect(page.getByTestId('roster-chip-ibn-sina')).toHaveCount(0);
    }
  });
});
