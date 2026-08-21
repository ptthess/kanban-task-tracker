// Kanban Board Application with Supabase
const DEFAULT_BOARD_ID = 'default-board';
const LAST_BOARD_STORAGE_KEY = 'kanban-last-board-id';
const GUEST_STATE_KEY = 'kanban-guest-state';

class KanbanBoard {
    constructor() {
        this.tickets = [];
        this.boards = [];
        this.currentBoardId = null;
        this.currentTicketId = null;
        this.filterStartDate = null;
        this.filterEndDate = null;
        this.supabase = null;
        this.user = null;
        this.isAuthorized = false;
        this.isGuest = false;
        this.guestTicketsByBoard = {};
        this.historyData = [];

        window.kanbanBoard = this;

        this.init();
    }

    looksLikeAnonKey(value) {
        const key = String(value || '').replace(/\s/g, '');
        return (
            (key.startsWith('eyJ') && key.split('.').length === 3) ||
            key.startsWith('sb_publishable_')
        );
    }

    hasSupabaseConfig() {
        return (
            typeof supabase !== 'undefined' &&
            typeof SUPABASE_CONFIG !== 'undefined' &&
            Boolean(SUPABASE_CONFIG?.url) &&
            !SUPABASE_CONFIG.url.includes('YOUR_PROJECT_REF') &&
            this.looksLikeAnonKey(SUPABASE_CONFIG?.anonKey)
        );
    }

    cloneSampleKanban() {
        const fallback = {
            currentBoardId: 'sample-project',
            boards: [
                {
                    id: 'sample-project',
                    name: 'Sample Project',
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                }
            ],
            ticketsByBoard: { 'sample-project': [] }
        };
        const source = typeof SAMPLE_KANBAN !== 'undefined' ? SAMPLE_KANBAN : fallback;
        return JSON.parse(JSON.stringify(source));
    }

    async init() {
        this.setupEventListeners();
        this.loadTheme();
        this.showAuthCallbackError();

        if (!this.hasSupabaseConfig()) {
            if (
                typeof SUPABASE_CONFIG !== 'undefined' &&
                SUPABASE_CONFIG.url &&
                !String(SUPABASE_CONFIG.url).includes('YOUR_PROJECT_REF')
            ) {
                this.showError(
                    'Saved boards are misconfigured: the Supabase anon key is not a full anon or publishable key.'
                );
            }
            this.showLoginScreen();
            return;
        }

        const anonKey = String(SUPABASE_CONFIG.anonKey || '').replace(/\s/g, '');
        this.supabase = supabase.createClient(SUPABASE_CONFIG.url.trim(), anonKey, {
            auth: {
                detectSessionInUrl: true,
                persistSession: true,
                autoRefreshToken: true,
                flowType: 'pkce'
            }
        });

        this.supabase.auth.onAuthStateChange(async (event, session) => {
            if (this.isGuest && event !== 'SIGNED_IN') return;

            if (session && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) {
                await this.handleAuthState(session);
                this.clearAuthParamsFromUrl();
                return;
            }

            if (!session && (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') && !this.isGuest) {
                this.showLoginScreen();
            }
        });
    }

    showAuthCallbackError() {
        const params = new URLSearchParams(window.location.search);
        const error = params.get('error_description') || params.get('error');
        if (error) {
            this.showError(error.replace(/\+/g, ' '));
        }
    }

    clearAuthParamsFromUrl() {
        if (!window.history.replaceState) return;
        const url = new URL(window.location.href);
        if (!url.search && !url.hash) return;
        url.search = '';
        url.hash = '';
        window.history.replaceState({}, document.title, url.pathname);
    }

    async handleAuthState(session) {
        this.user = session.user;
        const userEmail = (this.user.email || '').trim().toLowerCase();
        const allowedEmail = String(SUPABASE_CONFIG.allowedEmail || '').trim().toLowerCase();

        if (!userEmail || userEmail !== allowedEmail) {
            await this.supabase.auth.signOut();
            this.showError(
                userEmail
                    ? `Signed in as ${userEmail}, which is not authorized to open saved boards. You can still try the sample board.`
                    : 'This Google account is not authorized to open saved boards. You can still try the sample board.'
            );
            this.showLoginScreen();
            return;
        }

        this.isGuest = false;
        this.isAuthorized = true;
        this.showApp();
        await this.loadBoards();
        await this.loadData();
        this.renderBoardSelector();
        this.updateBoardTitle();
        this.renderBoard();
    }

    enterGuestMode() {
        this.isGuest = true;
        this.isAuthorized = true;
        this.user = null;
        this.loadGuestState();
        const errorEl = document.getElementById('login-error');
        if (errorEl) errorEl.style.display = 'none';
        this.showApp();
        this.renderBoardSelector();
        this.updateBoardTitle();
        this.renderBoard();
        this.updateDataStatus('Using this browser only');
    }

    exitGuestMode() {
        this.saveGuestState();
        this.isGuest = false;
        this.isAuthorized = false;
        this.user = null;
        this.tickets = [];
        this.boards = [];
        this.currentBoardId = null;
        this.guestTicketsByBoard = {};
        this.showLoginScreen();
    }

    loadGuestState() {
        let state = null;
        try {
            const raw = localStorage.getItem(GUEST_STATE_KEY);
            if (raw) state = JSON.parse(raw);
        } catch {
            state = null;
        }

        if (!state?.boards?.length) {
            state = this.cloneSampleKanban();
        }

        this.boards = state.boards;
        this.guestTicketsByBoard = state.ticketsByBoard || {};
        const savedId = state.currentBoardId;
        const savedExists = savedId && this.boards.some((b) => b.id === savedId);
        this.currentBoardId = savedExists ? savedId : this.boards[0].id;
        this.tickets = this.guestTicketsByBoard[this.currentBoardId] || [];
        this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
    }

    saveGuestState() {
        if (!this.isGuest) return;
        if (this.currentBoardId) {
            this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
        }
        const state = {
            currentBoardId: this.currentBoardId,
            boards: this.boards,
            ticketsByBoard: this.guestTicketsByBoard
        };
        localStorage.setItem(GUEST_STATE_KEY, JSON.stringify(state));
    }

    persist() {
        if (this.isGuest) {
            this.saveGuestState();
            this.updateDataStatus('Saved on this device', true);
            return Promise.resolve();
        }
        return this.saveData();
    }

    showLoginScreen() {
        document.getElementById('login-screen').style.display = 'flex';
        document.getElementById('app-container').style.display = 'none';
        this.isAuthorized = false;
        this.isGuest = false;
        const logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) logoutBtn.textContent = 'Logout';
        const emailEl = document.getElementById('user-email');
        if (emailEl) emailEl.textContent = '';
    }

    showApp() {
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('app-container').style.display = 'block';
        const emailEl = document.getElementById('user-email');
        const logoutBtn = document.getElementById('logout-btn');
        if (this.isGuest) {
            if (emailEl) emailEl.textContent = 'Sample board · this device only';
            if (logoutBtn) logoutBtn.textContent = 'Exit sample';
        } else if (this.user) {
            if (emailEl) emailEl.textContent = this.user.email;
            if (logoutBtn) logoutBtn.textContent = 'Logout';
        }
    }

    showError(message) {
        const errorEl = document.getElementById('login-error');
        if (errorEl) {
            errorEl.textContent = message;
            errorEl.style.display = 'block';
        } else {
            alert(message);
        }
    }

    setupEventListeners() {
        document.getElementById('google-login-btn').addEventListener('click', () => this.signInWithGoogle());
        document.getElementById('guest-demo-btn').addEventListener('click', () => this.enterGuestMode());
        document.getElementById('logout-btn').addEventListener('click', () => this.signOut());

        // Add ticket buttons
        document.querySelectorAll('.add-ticket-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                if (!this.isAuthorized) return;
                const column = e.target.getAttribute('data-column');
                this.openTicketModal(null, column);
            });
        });

        // Modal controls
        document.getElementById('close-modal').addEventListener('click', () => this.closeModal());
        document.getElementById('cancel-ticket').addEventListener('click', () => this.closeModal());
        document.getElementById('save-ticket').addEventListener('click', () => this.saveTicket());
        document.getElementById('delete-ticket').addEventListener('click', () => this.deleteTicket());

        // Filter controls
        document.getElementById('apply-filter').addEventListener('click', () => this.applyFilter());
        document.getElementById('clear-filter').addEventListener('click', () => this.clearFilter());

        // Update History
        document.getElementById('update-history-btn').addEventListener('click', () => this.openHistoryModal());
        document.getElementById('close-history-modal').addEventListener('click', () => this.closeHistoryModal());
        document.getElementById('close-history-btn').addEventListener('click', () => this.closeHistoryModal());
        document.getElementById('history-view-mode').addEventListener('change', (e) => this.renderHistory(e.target.value));
        
        // Close history modal on outside click
        document.getElementById('history-modal').addEventListener('click', (e) => {
            if (e.target.id === 'history-modal') {
                this.closeHistoryModal();
            }
        });

        // CSV import
        document.getElementById('import-csv').addEventListener('click', () => {
            document.getElementById('csv-file-input').click();
        });
        document.getElementById('csv-file-input').addEventListener('change', (e) => this.importCSV(e));

        // JSON export/import
        document.getElementById('export-json').addEventListener('click', () => this.exportJSON());
        document.getElementById('import-json').addEventListener('click', () => {
            document.getElementById('json-file-input').click();
        });
        document.getElementById('json-file-input').addEventListener('change', (e) => this.importJSON(e));

        // Theme selector
        document.getElementById('theme-select').addEventListener('change', (e) => {
            this.setTheme(e.target.value);
        });

        // Board selector
        document.getElementById('board-select').addEventListener('change', (e) => {
            if (!this.isAuthorized) return;
            this.switchBoard(e.target.value);
        });
        document.getElementById('new-board-btn').addEventListener('click', () => this.promptCreateBoard());
        document.getElementById('rename-board-btn').addEventListener('click', () => this.promptRenameBoard());
        document.getElementById('delete-board-btn').addEventListener('click', () => this.promptDeleteBoard());

        // Close modal on outside click
        document.getElementById('ticket-modal').addEventListener('click', (e) => {
            if (e.target.id === 'ticket-modal') {
                this.closeModal();
            }
        });
    }

    async signInWithGoogle() {
        if (!this.hasSupabaseConfig() || !this.supabase) {
            this.showError('Saved boards are not configured on this copy. You can still try the sample board.');
            return;
        }
        try {
            const { error } = await this.supabase.auth.signInWithOAuth({
                provider: 'google',
                options: {
                    redirectTo: `${window.location.origin}/`
                }
            });
            if (error) throw error;
        } catch (error) {
            console.error('Error signing in:', error);
            this.showError('Failed to sign in: ' + error.message);
        }
    }

    async signOut() {
        if (this.isGuest) {
            this.exitGuestMode();
            return;
        }
        if (this.supabase) {
            await this.supabase.auth.signOut();
        }
        this.showLoginScreen();
    }

    getCurrentBoard() {
        return this.boards.find(b => b.id === this.currentBoardId) || null;
    }

    boardNameExists(name, excludeBoardId = null) {
        const normalized = name.trim().toLowerCase();
        return this.boards.some(
            b => b.name.trim().toLowerCase() === normalized && b.id !== excludeBoardId
        );
    }

    slugifyBoardName(name) {
        return (name || 'board')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'board';
    }

    updateBoardTitle() {
        const titleEl = document.getElementById('board-title');
        if (!titleEl) return;
        const board = this.getCurrentBoard();
        titleEl.textContent = board ? board.name : 'Kanban Task Tracker';
    }

    updateDeleteBoardButton() {
        const deleteBtn = document.getElementById('delete-board-btn');
        if (!deleteBtn) return;
        const canDelete = this.boards.length > 1;
        deleteBtn.disabled = !canDelete;
        deleteBtn.title = canDelete
            ? 'Delete this project board and all its cards'
            : 'Cannot delete the last board';
    }

    renderBoardSelector() {
        const select = document.getElementById('board-select');
        if (!select) return;

        select.innerHTML = '';
        this.boards.forEach(board => {
            const option = document.createElement('option');
            option.value = board.id;
            option.textContent = board.name;
            select.appendChild(option);
        });

        if (this.currentBoardId) {
            select.value = this.currentBoardId;
        }

        this.updateDeleteBoardButton();
    }

    async loadBoards() {
        if (!this.isAuthorized) return;
        if (this.isGuest) return;

        try {
            const { data, error } = await this.supabase
                .from('boards')
                .select('*')
                .order('created_at', { ascending: true });

            if (error) {
                if (error.code === 'PGRST116' || error.message?.includes('boards')) {
                    this.showError('Boards table not found. Run scripts/database_schema.sql in the Supabase SQL editor.');
                    return;
                }
                throw error;
            }

            this.boards = (data || []).map(board => ({
                id: board.id,
                name: board.name,
                createdAt: board.created_at,
                updatedAt: board.updated_at
            }));

            if (this.boards.length === 0) {
                await this.createBoard('My Board', DEFAULT_BOARD_ID, { select: true, silent: true });
                return;
            }

            const savedBoardId = localStorage.getItem(LAST_BOARD_STORAGE_KEY);
            const savedExists = savedBoardId && this.boards.some(b => b.id === savedBoardId);
            this.currentBoardId = savedExists ? savedBoardId : this.boards[0].id;
        } catch (error) {
            console.error('Error loading boards:', error);
            this.showError('Failed to load boards: ' + error.message);
            this.boards = [];
            this.currentBoardId = null;
        }
    }

    async switchBoard(boardId) {
        if (!boardId || boardId === this.currentBoardId) return;
        if (!this.boards.some(b => b.id === boardId)) return;

        if (this.isGuest) {
            this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
            this.currentBoardId = boardId;
            this.tickets = this.guestTicketsByBoard[boardId] || [];
            this.guestTicketsByBoard[boardId] = this.tickets;
            this.saveGuestState();
            this.clearFilter(false);
            this.updateBoardTitle();
            this.renderBoardSelector();
            this.renderBoard();
            return;
        }

        this.currentBoardId = boardId;
        localStorage.setItem(LAST_BOARD_STORAGE_KEY, boardId);
        this.clearFilter(false);
        await this.loadData();
        this.updateBoardTitle();
        this.renderBoardSelector();
        this.renderBoard();
    }

    async createBoard(name, forcedId = null, options = {}) {
        const { select = true, silent = false } = options;
        const trimmed = (name || '').trim();
        if (!trimmed) {
            if (!silent) alert('Please enter a board name.');
            return null;
        }
        if (this.boardNameExists(trimmed)) {
            if (!silent) alert('A board with that name already exists.');
            return null;
        }

        const board = {
            id: forcedId || this.generateId(),
            name: trimmed,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        try {
            if (!this.isGuest) {
                const { error } = await this.supabase.from('boards').insert({
                    id: board.id,
                    name: board.name
                });
                if (error) throw error;
            } else {
                this.guestTicketsByBoard[board.id] = [];
            }

            this.boards.push(board);
            this.boards.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

            if (select) {
                this.currentBoardId = board.id;
                if (this.isGuest) {
                    this.tickets = this.guestTicketsByBoard[board.id] || [];
                    this.saveGuestState();
                } else {
                    localStorage.setItem(LAST_BOARD_STORAGE_KEY, board.id);
                    this.tickets = [];
                }
                this.clearFilter(false);
                this.renderBoardSelector();
                this.updateBoardTitle();
                this.renderBoard();
            }

            return board;
        } catch (error) {
            console.error('Error creating board:', error);
            if (!silent) this.showError('Failed to create board: ' + error.message);
            return null;
        }
    }

    promptCreateBoard() {
        if (!this.isAuthorized) return;
        const name = prompt('Enter a name for the new project board:');
        if (name === null) return;
        this.createBoard(name);
    }

    async renameBoard(boardId, name) {
        const trimmed = (name || '').trim();
        if (!trimmed) {
            alert('Please enter a board name.');
            return false;
        }
        if (this.boardNameExists(trimmed, boardId)) {
            alert('A board with that name already exists.');
            return false;
        }

        try {
            if (!this.isGuest) {
                const { error } = await this.supabase
                    .from('boards')
                    .update({ name: trimmed })
                    .eq('id', boardId);
                if (error) throw error;
            }

            const board = this.boards.find(b => b.id === boardId);
            if (board) {
                board.name = trimmed;
                board.updatedAt = new Date().toISOString();
            }

            this.renderBoardSelector();
            if (boardId === this.currentBoardId) {
                this.updateBoardTitle();
            }
            if (this.isGuest) this.saveGuestState();
            return true;
        } catch (error) {
            console.error('Error renaming board:', error);
            this.showError('Failed to rename board: ' + error.message);
            return false;
        }
    }

    promptRenameBoard() {
        if (!this.isAuthorized || !this.currentBoardId) return;
        const board = this.getCurrentBoard();
        if (!board) return;
        const name = prompt('Rename project board:', board.name);
        if (name === null) return;
        this.renameBoard(this.currentBoardId, name);
    }

    async deleteBoard(boardId) {
        if (this.boards.length <= 1) {
            alert('You cannot delete the last board.');
            return false;
        }

        const board = this.boards.find(b => b.id === boardId);
        if (!board) return false;

        try {
            if (!this.isGuest) {
                const { error } = await this.supabase
                    .from('boards')
                    .delete()
                    .eq('id', boardId);
                if (error) throw error;
            } else {
                delete this.guestTicketsByBoard[boardId];
            }

            this.boards = this.boards.filter(b => b.id !== boardId);

            if (this.currentBoardId === boardId) {
                this.currentBoardId = this.boards[0].id;
                if (this.isGuest) {
                    this.tickets = this.guestTicketsByBoard[this.currentBoardId] || [];
                    this.guestTicketsByBoard[this.currentBoardId] = this.tickets;
                    this.saveGuestState();
                } else {
                    localStorage.setItem(LAST_BOARD_STORAGE_KEY, this.currentBoardId);
                    this.clearFilter(false);
                    await this.loadData();
                }
            } else if (this.isGuest) {
                this.saveGuestState();
            }

            this.renderBoardSelector();
            this.updateBoardTitle();
            this.renderBoard();
            return true;
        } catch (error) {
            console.error('Error deleting board:', error);
            this.showError('Failed to delete board: ' + error.message);
            return false;
        }
    }

    promptDeleteBoard() {
        if (!this.isAuthorized || !this.currentBoardId) return;
        if (this.boards.length <= 1) {
            alert('You cannot delete the last board.');
            return;
        }

        const board = this.getCurrentBoard();
        if (!board) return;

        const confirmed = confirm(
            `Delete "${board.name}"?\n\nAll cards on this board will be permanently deleted. This cannot be undone.`
        );
        if (!confirmed) return;
        this.deleteBoard(this.currentBoardId);
    }

    // Data Management - Supabase
    async loadData() {
        if (!this.isAuthorized || !this.currentBoardId) return;
        if (this.isGuest) return;

        try {
            const { data, error } = await this.supabase
                .from('tickets')
                .select('*')
                .eq('board_id', this.currentBoardId)
                .order('created_at', { ascending: true });

            if (error) {
                if (error.code === 'PGRST116') {
                    // Table doesn't exist - show helpful message
                    this.showError('Database table not found. Please run the SQL schema in Supabase SQL Editor.');
                    console.error('Table "tickets" does not exist. Run scripts/database_schema.sql');
                    return;
                }
                throw error;
            }

            this.tickets = (data || []).map(ticket => ({
                id: ticket.id,
                boardId: ticket.board_id,
                title: ticket.title,
                description: ticket.description || '',
                category: ticket.category || 'Task',
                dueDate: ticket.due_date ? new Date(ticket.due_date).toISOString() : null,
                column: ticket.column_name || 'ideas',
                createdAt: ticket.created_at,
                updatedAt: ticket.updated_at
            }));

            this.updateDataStatus('Data loaded from Supabase');
        } catch (error) {
            console.error('Error loading data:', error);
            this.showError('Failed to load data: ' + error.message);
            this.tickets = [];
        }
    }

    async saveData() {
        if (!this.isAuthorized) {
            console.error('Cannot save: User not authorized');
            return;
        }

        if (!this.currentBoardId) {
            console.error('Cannot save: No board selected');
            return;
        }

        if (this.isGuest) {
            this.saveGuestState();
            this.updateDataStatus('Saved on this device', true);
            return;
        }

        const { data: { session } } = await this.supabase.auth.getSession();
        if (!session) {
            console.error('Cannot save: No active session');
            this.showError('Session expired. Please sign in again.');
            return;
        }

        try {
            if (this.tickets.length === 0) {
                const { error: deleteError } = await this.supabase
                    .from('tickets')
                    .delete()
                    .eq('board_id', this.currentBoardId);

                if (deleteError && deleteError.code !== 'PGRST116') {
                    console.error('Delete error:', deleteError);
                    throw deleteError;
                }
                this.updateDataStatus('✓ Saved to Supabase', true);
                return;
            }

            // Use upsert to insert or update tickets
            const ticketsToUpsert = this.tickets.map(ticket => ({
                id: ticket.id,
                board_id: this.currentBoardId,
                title: ticket.title,
                description: ticket.description || null,
                category: ticket.category || 'Task',
                due_date: ticket.dueDate ? new Date(ticket.dueDate).toISOString() : null,
                column_name: ticket.column || 'ideas'
            }));

            // First, get existing ticket IDs for this board only
            const { data: existingTickets, error: fetchError } = await this.supabase
                .from('tickets')
                .select('id')
                .eq('board_id', this.currentBoardId);

            if (fetchError && fetchError.code !== 'PGRST116') {
                console.error('Fetch error:', fetchError);
                throw fetchError;
            }

            const existingIds = new Set((existingTickets || []).map(t => t.id));
            const currentIds = new Set(this.tickets.map(t => t.id));

            // Delete tickets that no longer exist on this board
            const idsToDelete = Array.from(existingIds).filter(id => !currentIds.has(id));
            if (idsToDelete.length > 0) {
                const { error: deleteError } = await this.supabase
                    .from('tickets')
                    .delete()
                    .in('id', idsToDelete)
                    .eq('board_id', this.currentBoardId);

                if (deleteError) {
                    console.error('Delete error:', deleteError);
                    throw deleteError;
                }
            }

            // Upsert all current tickets
            const { error: upsertError } = await this.supabase
                .from('tickets')
                .upsert(ticketsToUpsert, { onConflict: 'id' });

            if (upsertError) {
                console.error('Upsert error:', upsertError);
                console.error('Error details:', JSON.stringify(upsertError, null, 2));
                throw upsertError;
            }

            this.updateDataStatus('✓ Saved to Supabase', true);
        } catch (error) {
            console.error('Error saving data:', error);
            console.error('Error code:', error.code);
            console.error('Error message:', error.message);
            console.error('Error details:', error);
            
            let errorMessage = 'Failed to save data: ' + (error.message || error);
            if (error.code === '42501' || error.message?.includes('permission')) {
                errorMessage = 'Permission denied. Please check that your email matches the authorized email and that RLS policies are set up correctly.';
            }
            this.showError(errorMessage);
        }
    }

    generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    }

    // Ticket Management
    createTicket(title, description, category, dueDate, column) {
        const ticket = {
            id: this.generateId(),
            boardId: this.currentBoardId,
            title: title || 'Untitled Ticket',
            description: description || '',
            category: category || 'Task',
            dueDate: dueDate || null,
            column: column || 'ideas',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        this.tickets.push(ticket);
        this.persist().catch(err => console.error('Error saving after create:', err));
        return ticket;
    }

    updateTicket(id, updates) {
        const ticket = this.tickets.find(t => t.id === id);
        if (ticket) {
            Object.assign(ticket, updates);
            ticket.updatedAt = new Date().toISOString();
            this.persist().catch(err => console.error('Error saving after update:', err));
            return ticket;
        }
        return null;
    }

    deleteTicketById(id) {
        this.tickets = this.tickets.filter(t => t.id !== id);
        this.persist().catch(err => console.error('Error saving after delete:', err));
    }

    moveTicket(id, newColumn) {
        const ticket = this.tickets.find(t => t.id === id);
        if (ticket) {
            ticket.column = newColumn;
            ticket.updatedAt = new Date().toISOString();
            this.persist().catch(err => console.error('Error saving after move:', err));
            return ticket;
        }
        return null;
    }

    // Rendering
    renderBoard() {
        const columns = ['ideas', 'backlog', 'in-progress', 'done'];
        
        columns.forEach(column => {
            const container = document.getElementById(`tickets-${column}`);
            container.innerHTML = '';
            
            let tickets = this.tickets.filter(t => t.column === column);
            
            // Apply date filter if active
            if (this.filterStartDate || this.filterEndDate) {
                tickets = tickets.filter(ticket => {
                    if (!ticket.dueDate) return false;
                    const dueDate = new Date(ticket.dueDate);
                    const start = this.filterStartDate ? new Date(this.filterStartDate) : null;
                    const end = this.filterEndDate ? new Date(this.filterEndDate) : null;
                    
                    if (start && dueDate < start) return false;
                    if (end && dueDate > end) return false;
                    return true;
                });
            }
            
            tickets.forEach(ticket => {
                const ticketElement = this.createTicketElement(ticket);
                container.appendChild(ticketElement);
            });
            
            // Update count
            const count = this.tickets.filter(t => t.column === column).length;
            document.getElementById(`count-${column}`).textContent = count;
        });

        this.setupDragAndDrop();
    }

    createTicketElement(ticket) {
        const div = document.createElement('div');
        div.className = 'ticket';
        div.draggable = true;
        div.dataset.ticketId = ticket.id;

        const title = document.createElement('div');
        title.className = 'ticket-title';
        title.textContent = ticket.title;

        const meta = document.createElement('div');
        meta.className = 'ticket-meta';

        // Category label
        if (ticket.category) {
            const label = document.createElement('span');
            label.className = `ticket-label ${ticket.category.toLowerCase()}`;
            label.textContent = ticket.category;
            meta.appendChild(label);
        }

        // Due date
        if (ticket.dueDate) {
            const dueDate = document.createElement('span');
            dueDate.className = 'ticket-due-date';
            const date = new Date(ticket.dueDate);
            const now = new Date();
            if (date < now && ticket.column !== 'done') {
                dueDate.classList.add('overdue');
            }
            dueDate.textContent = this.formatDateShort(date);
            meta.appendChild(dueDate);
        }

        div.appendChild(title);
        div.appendChild(meta);

        div.addEventListener('click', () => {
            this.openTicketModal(ticket.id);
        });

        return div;
    }

    formatDate(date) {
        const options = { 
            month: 'short', 
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit'
        };
        return date.toLocaleDateString('en-US', options);
    }

    formatDateShort(date) {
        const options = { 
            month: 'short', 
            day: 'numeric'
        };
        return date.toLocaleDateString('en-US', options);
    }

    // Modal Management
    openTicketModal(ticketId = null, defaultColumn = null) {
        const modal = document.getElementById('ticket-modal');
        modal.classList.add('active');
        
        if (ticketId) {
            const ticket = this.tickets.find(t => t.id === ticketId);
            if (ticket) {
                this.currentTicketId = ticketId;
                document.getElementById('ticket-title').value = ticket.title;
                document.getElementById('ticket-description').value = ticket.description || '';
                document.getElementById('ticket-category').value = ticket.category || 'Task';
                document.getElementById('ticket-column').value = ticket.column;
                
                if (ticket.dueDate) {
                    const date = new Date(ticket.dueDate);
                    const localDateTime = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
                        .toISOString()
                        .slice(0, 16);
                    document.getElementById('ticket-due-date').value = localDateTime;
                } else {
                    document.getElementById('ticket-due-date').value = '';
                }
                
                document.getElementById('delete-ticket').style.display = 'block';
            }
        } else {
            this.currentTicketId = null;
            document.getElementById('ticket-title').value = '';
            document.getElementById('ticket-description').value = '';
            document.getElementById('ticket-category').value = 'Task';
            document.getElementById('ticket-column').value = defaultColumn || 'ideas';
            document.getElementById('ticket-due-date').value = '';
            document.getElementById('delete-ticket').style.display = 'none';
        }
    }

    closeModal() {
        document.getElementById('ticket-modal').classList.remove('active');
        this.currentTicketId = null;
    }

    saveTicket() {
        if (!this.currentBoardId) {
            alert('No project board selected.');
            return;
        }

        const title = document.getElementById('ticket-title').value.trim();
        const description = document.getElementById('ticket-description').value.trim();
        const category = document.getElementById('ticket-category').value;
        const column = document.getElementById('ticket-column').value;
        const dueDateInput = document.getElementById('ticket-due-date').value;
        const dueDate = dueDateInput ? new Date(dueDateInput).toISOString() : null;

        if (!title) {
            alert('Please enter a title for the ticket');
            return;
        }

        if (this.currentTicketId) {
            // Update existing ticket
            this.updateTicket(this.currentTicketId, {
                title,
                description,
                category,
                column,
                dueDate
            });
        } else {
            // Create new ticket
            this.createTicket(title, description, category, dueDate, column);
        }

        this.closeModal();
        this.renderBoard();
    }

    deleteTicket() {
        if (this.currentTicketId && confirm('Are you sure you want to delete this ticket?')) {
            this.deleteTicketById(this.currentTicketId);
            this.closeModal();
            this.renderBoard();
        }
    }

    // Drag and Drop
    setupDragAndDrop() {
        const tickets = document.querySelectorAll('.ticket');
        const containers = document.querySelectorAll('.tickets-container');

        tickets.forEach(ticket => {
            ticket.addEventListener('dragstart', (e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/html', ticket.outerHTML);
                e.dataTransfer.setData('ticket-id', ticket.dataset.ticketId);
                ticket.classList.add('dragging');
            });

            ticket.addEventListener('dragend', (e) => {
                ticket.classList.remove('dragging');
            });
        });

        containers.forEach(container => {
            container.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                container.classList.add('drag-over');
            });

            container.addEventListener('dragleave', () => {
                container.classList.remove('drag-over');
            });

            container.addEventListener('drop', (e) => {
                e.preventDefault();
                container.classList.remove('drag-over');
                
                const ticketId = e.dataTransfer.getData('ticket-id');
                const column = container.closest('.column').dataset.column;
                
                this.moveTicket(ticketId, column);
                this.renderBoard();
            });
        });
    }

    // Filtering
    applyFilter() {
        const startDate = document.getElementById('filter-start-date').value;
        const endDate = document.getElementById('filter-end-date').value;
        
        this.filterStartDate = startDate || null;
        this.filterEndDate = endDate || null;
        
        this.renderBoard();
    }

    clearFilter(rerender = true) {
        document.getElementById('filter-start-date').value = '';
        document.getElementById('filter-end-date').value = '';
        this.filterStartDate = null;
        this.filterEndDate = null;
        if (rerender) {
            this.renderBoard();
        }
    }

    // CSV Import
    importCSV(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            const text = e.target.result;
            this.parseCSV(text);
            event.target.value = '';
        };
        reader.readAsText(file);
    }

    parseCSV(csvText) {
        const lines = csvText.split('\n');
        if (lines.length < 2) return;

        const headerLine = lines[0].trim();
        const headers = this.parseCSVLine(headerLine).map(h => h.trim());
        const importedTickets = [];

        for (let i = 1; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line) continue;

            const values = this.parseCSVLine(line);
            if (values.length < headers.length) continue;

            const row = {};
            headers.forEach((header, index) => {
                row[header] = values[index] || '';
            });

            const cardName = row['Card Name'] || '';
            const cardDescription = row['Card Description'] || '';
            const labels = row['Labels'] || '';
            const dueDate = row['Due Date'] || '';
            const listName = row['List Name'] || '';

            if (!cardName) continue;

            let category = 'Task';
            if (labels) {
                const categoryMatch = labels.match(/^(\w+)\s*\(/);
                if (categoryMatch) {
                    category = categoryMatch[1];
                }
            }

            let column = 'ideas';
            if (listName === 'Ideas') {
                column = 'ideas';
            } else if (listName === 'Backlog (Accepted Ideas)') {
                column = 'backlog';
            } else if (listName === 'In Progress') {
                column = 'in-progress';
            } else if (listName === 'Done') {
                column = 'done';
            }

            let parsedDueDate = null;
            if (dueDate) {
                const date = new Date(dueDate);
                if (!isNaN(date.getTime())) {
                    parsedDueDate = date.toISOString();
                }
            }

            const existingTicket = this.tickets.find(t => 
                t.title.toLowerCase() === cardName.toLowerCase()
            );

            if (!existingTicket) {
                importedTickets.push({
                    id: this.generateId(),
                    boardId: this.currentBoardId,
                    title: cardName,
                    description: cardDescription,
                    category: category,
                    dueDate: parsedDueDate,
                    column: column,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                });
            }
        }

        this.tickets.push(...importedTickets);
        this.persist().catch(err => console.error('Error saving after CSV import:', err));
        this.renderBoard();

        alert(`Imported ${importedTickets.length} tickets from CSV`);
    }

    parseCSVLine(line) {
        const values = [];
        let current = '';
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const char = line[i];
            const nextChar = line[i + 1];

            if (char === '"') {
                if (inQuotes && nextChar === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                values.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }
        values.push(current.trim());

        return values;
    }

    // JSON Export/Import
    exportJSON() {
        const board = this.getCurrentBoard();
        const exportPayload = {
            boardId: this.currentBoardId,
            boardName: board ? board.name : 'board',
            exportedAt: new Date().toISOString(),
            tickets: this.tickets
        };
        const dataStr = JSON.stringify(exportPayload, null, 2);
        const dataBlob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(dataBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${this.slugifyBoardName(board?.name)}-kanban.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    importJSON(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const parsed = JSON.parse(e.target.result);
                const imported = Array.isArray(parsed) ? parsed : parsed.tickets;
                if (!Array.isArray(imported)) {
                    alert('Invalid JSON format. Expected an array of tickets or an export object with a tickets array.');
                    return;
                }

                let importCount = 0;
                imported.forEach(ticket => {
                    if (!this.tickets.find(t => t.id === ticket.id)) {
                        if (!ticket.id) {
                            ticket.id = this.generateId();
                        }
                        ticket.boardId = this.currentBoardId;
                        this.tickets.push(ticket);
                        importCount++;
                    }
                });
                this.persist().catch(err => console.error('Error saving after JSON import:', err));
                this.renderBoard();
                alert(`Imported ${importCount} tickets into the current board`);
            } catch (error) {
                alert('Error parsing JSON file: ' + error.message);
            }
            event.target.value = '';
        };
        reader.readAsText(file);
    }

    updateDataStatus(message, isSuccess = false) {
        const statusEl = document.getElementById('data-status');
        if (!statusEl) return;

        statusEl.textContent = message;
        statusEl.style.color = isSuccess ? '#4caf50' : 'var(--text-secondary)';
        
        if (isSuccess) {
            setTimeout(() => {
                statusEl.textContent = this.isGuest ? 'Using this browser only' : 'Connected to Supabase';
                statusEl.style.color = 'var(--text-secondary)';
            }, 3000);
        }
    }

    // Update History
    async openHistoryModal() {
        if (!this.isAuthorized) return;

        const modal = document.getElementById('history-modal');
        modal.classList.add('active');
        
        // Show loading state
        const contentEl = document.getElementById('history-content');
        if (contentEl) {
            contentEl.innerHTML = '<p style="text-align: center; color: var(--text-secondary); padding: 20px;">Loading history...</p>';
        }
        
        // Load history data
        await this.loadHistory();
        
        // Render with default view mode
        const viewMode = document.getElementById('history-view-mode').value;
        this.renderHistory(viewMode);
    }

    closeHistoryModal() {
        document.getElementById('history-modal').classList.remove('active');
    }

    async loadHistory() {
        if (!this.isAuthorized || !this.currentBoardId) return;

        if (this.isGuest) {
            this.historyData = this.tickets
                .filter((ticket) => ticket.column === 'done')
                .map((ticket) => ({
                    id: ticket.id,
                    title: ticket.title,
                    description: ticket.description || '',
                    category: ticket.category || 'Task',
                    updatedAt: ticket.updatedAt ? new Date(ticket.updatedAt) : null
                }));
            return;
        }

        try {
            const { data, error } = await this.supabase
                .from('tickets')
                .select('*')
                .eq('board_id', this.currentBoardId)
                .eq('column_name', 'done')
                .order('updated_at', { ascending: false });

            if (error) {
                console.error('Error loading history from Supabase:', error);
                this.historyData = [];
                return;
            }

            this.historyData = (data || []).map(ticket => ({
                id: ticket.id,
                title: ticket.title,
                description: ticket.description || '',
                category: ticket.category || 'Task',
                updatedAt: ticket.updated_at ? new Date(ticket.updated_at) : null
            }));
        } catch (error) {
            console.error('Error loading history:', error);
            this.historyData = [];
        }
    }

    renderHistory(viewMode) {
        const contentEl = document.getElementById('history-content');
        if (!contentEl) return;

        if (!this.historyData || this.historyData.length === 0) {
            contentEl.innerHTML = '<p style="text-align: center; color: var(--text-secondary); padding: 20px;">No completed tasks found.</p>';
            return;
        }

        // Group tickets by time period
        const grouped = this.groupHistoryByPeriod(this.historyData, viewMode);

        let html = '';
        const periods = Object.keys(grouped).sort((a, b) => {
            // Sort by date, most recent first
            // Handle different period formats
            if (viewMode === 'week') {
                // For weeks, compare as strings (YYYY-WW format)
                return b.localeCompare(a);
            } else if (viewMode === 'month') {
                // For months, compare as strings (YYYY-MM format)
                return b.localeCompare(a);
            } else {
                // For days, compare as dates
                return new Date(b) - new Date(a);
            }
        });

        if (periods.length === 0) {
            html = '<p style="text-align: center; color: var(--text-secondary); padding: 20px;">No completed tasks found.</p>';
        } else {
            periods.forEach(period => {
                const tickets = grouped[period];
                html += this.renderHistoryPeriod(period, tickets, viewMode);
            });
        }

        contentEl.innerHTML = html;
    }

    groupHistoryByPeriod(tickets, viewMode) {
        const grouped = {};

        tickets.forEach(ticket => {
            // Use updatedAt if available, otherwise use current date as fallback
            let date;
            if (ticket.updatedAt) {
                date = new Date(ticket.updatedAt);
                // Check if date is valid
                if (isNaN(date.getTime())) {
                    console.warn('Invalid date for ticket:', ticket.id, ticket.updatedAt);
                    date = new Date(); // Fallback to current date
                }
            } else {
                console.warn('No updatedAt for ticket:', ticket.id, 'using current date');
                date = new Date(); // Fallback to current date
            }

            let periodKey;

            if (viewMode === 'day') {
                // Group by day: YYYY-MM-DD
                periodKey = date.toISOString().split('T')[0];
            } else if (viewMode === 'week') {
                // Group by week: YYYY-WW (week number)
                const weekStart = new Date(date);
                weekStart.setDate(date.getDate() - date.getDay()); // Start of week (Sunday)
                const year = weekStart.getFullYear();
                const weekNum = this.getWeekNumber(weekStart);
                periodKey = `${year}-W${weekNum.toString().padStart(2, '0')}`;
            } else if (viewMode === 'month') {
                // Group by month: YYYY-MM
                periodKey = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}`;
            }

            if (!grouped[periodKey]) {
                grouped[periodKey] = [];
            }
            grouped[periodKey].push(ticket);
        });

        return grouped;
    }

    getWeekNumber(date) {
        const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    }

    renderHistoryPeriod(period, tickets, viewMode) {
        let periodLabel;
        
        if (viewMode === 'day') {
            const date = new Date(period);
            periodLabel = date.toLocaleDateString('en-US', { 
                weekday: 'long', 
                year: 'numeric', 
                month: 'long', 
                day: 'numeric' 
            });
        } else if (viewMode === 'week') {
            const [year, week] = period.split('-W');
            const weekNum = parseInt(week);
            periodLabel = `Week ${weekNum}, ${year}`;
        } else if (viewMode === 'month') {
            const [year, month] = period.split('-');
            const date = new Date(year, parseInt(month) - 1, 1);
            periodLabel = date.toLocaleDateString('en-US', { 
                year: 'numeric', 
                month: 'long' 
            });
        }

        let html = `
            <div class="history-period" style="margin-bottom: 30px; border-bottom: 2px solid var(--border-color); padding-bottom: 20px;">
                <h3 style="color: var(--text-primary); margin-bottom: 15px; font-size: 18px;">${periodLabel}</h3>
                <div style="display: flex; flex-direction: column; gap: 10px;">
        `;

        tickets.forEach(ticket => {
            const updatedDate = new Date(ticket.updatedAt);
            const timeStr = updatedDate.toLocaleTimeString('en-US', { 
                hour: 'numeric', 
                minute: '2-digit',
                hour12: true 
            });

            html += `
                <div class="history-ticket" style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 15px; cursor: pointer;" onclick="kanbanBoard.openTicketFromHistory('${ticket.id}')">
                    <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 8px;">
                        <div style="flex: 1;">
                            <div style="font-weight: 600; color: var(--text-primary); margin-bottom: 5px;">${this.escapeHtml(ticket.title)}</div>
                            ${ticket.description ? `<div style="font-size: 12px; color: var(--text-tertiary); margin-top: 5px;">${this.escapeHtml(ticket.description.substring(0, 100))}${ticket.description.length > 100 ? '...' : ''}</div>` : ''}
                        </div>
                        <span class="ticket-label ${ticket.category.toLowerCase()}" style="margin-left: 10px;">${this.escapeHtml(ticket.category)}</span>
                    </div>
                    <div style="font-size: 11px; color: var(--text-tertiary); display: flex; align-items: center; gap: 5px;">
                        <span>✓ Completed</span>
                        <span style="margin: 0 5px;">•</span>
                        <span>${timeStr}</span>
                    </div>
                </div>
            `;
        });

        html += `
                </div>
                <div style="margin-top: 10px; font-size: 12px; color: var(--text-secondary);">
                    ${tickets.length} task${tickets.length !== 1 ? 's' : ''} completed
                </div>
            </div>
        `;

        return html;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    openTicketFromHistory(ticketId) {
        // Close history modal and open ticket modal
        this.closeHistoryModal();
        // Small delay to ensure modal closes before opening new one
        setTimeout(() => {
            this.openTicketModal(ticketId);
        }, 100);
    }

    // Theme Management
    loadTheme() {
        const savedTheme = localStorage.getItem('kanban-theme') || 'classic';
        this.setTheme(savedTheme, false);
    }

    setTheme(theme, save = true) {
        const body = document.body;
        const themeSelect = document.getElementById('theme-select');
        
        if (!body || !themeSelect) {
            setTimeout(() => this.setTheme(theme, save), 10);
            return;
        }
        
        if (theme === 'dark') {
            body.classList.add('dark-theme');
        } else {
            body.classList.remove('dark-theme');
        }
        
        themeSelect.value = theme;
        
        if (save) {
            localStorage.setItem('kanban-theme', theme);
        }
    }
}

// Initialize the application
document.addEventListener('DOMContentLoaded', () => {
    new KanbanBoard();
});
