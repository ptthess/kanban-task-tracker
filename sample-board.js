// Fake guest boards only. Do not replace this with an export of real tickets.
const SAMPLE_KANBAN = {
    currentBoardId: 'sample-project',
    boards: [
        {
            id: 'sample-project',
            name: 'Sample Project',
            createdAt: '2026-08-01T12:00:00.000Z',
            updatedAt: '2026-08-18T15:30:00.000Z'
        },
        {
            id: 'sample-website',
            name: 'Website Launch',
            createdAt: '2026-08-10T12:00:00.000Z',
            updatedAt: '2026-08-20T09:00:00.000Z'
        }
    ],
    ticketsByBoard: {
        'sample-project': [
            {
                id: 'sample-card-1',
                boardId: 'sample-project',
                title: 'Sketch a dark theme',
                description: 'Try a darker palette for long evening sessions.',
                category: 'Graphics',
                dueDate: '2026-09-04T17:00:00.000Z',
                column: 'ideas',
                createdAt: '2026-08-02T14:00:00.000Z',
                updatedAt: '2026-08-02T14:00:00.000Z'
            },
            {
                id: 'sample-card-2',
                boardId: 'sample-project',
                title: 'Add keyboard shortcuts',
                description: 'Open a card with Enter and move columns with the arrow keys.',
                category: 'Feature',
                dueDate: null,
                column: 'ideas',
                createdAt: '2026-08-03T10:00:00.000Z',
                updatedAt: '2026-08-03T10:00:00.000Z'
            },
            {
                id: 'sample-card-3',
                boardId: 'sample-project',
                title: 'Design login screen',
                description: 'Keep sign-in and the sample board as two clear choices.',
                category: 'Graphics',
                dueDate: '2026-08-28T17:00:00.000Z',
                column: 'backlog',
                createdAt: '2026-08-04T11:00:00.000Z',
                updatedAt: '2026-08-12T16:00:00.000Z'
            },
            {
                id: 'sample-card-4',
                boardId: 'sample-project',
                title: 'Write a short README',
                description: 'Cover local setup, guest mode, and how signed-in boards are stored.',
                category: 'Task',
                dueDate: '2026-08-25T17:00:00.000Z',
                column: 'in-progress',
                createdAt: '2026-08-08T09:30:00.000Z',
                updatedAt: '2026-08-19T13:00:00.000Z'
            },
            {
                id: 'sample-card-5',
                boardId: 'sample-project',
                title: 'Add column layout',
                description: 'Ideas, backlog, in progress, and done.',
                category: 'Task',
                dueDate: '2026-08-15T17:00:00.000Z',
                column: 'done',
                createdAt: '2026-08-01T13:00:00.000Z',
                updatedAt: '2026-08-14T18:20:00.000Z'
            }
        ],
        'sample-website': [
            {
                id: 'sample-web-1',
                boardId: 'sample-website',
                title: 'Choose a live demo URL',
                description: 'Point the homepage at GitHub Pages once the board is public.',
                category: 'Task',
                dueDate: '2026-09-01T17:00:00.000Z',
                column: 'backlog',
                createdAt: '2026-08-11T12:00:00.000Z',
                updatedAt: '2026-08-11T12:00:00.000Z'
            },
            {
                id: 'sample-web-2',
                boardId: 'sample-website',
                title: 'Fix mobile header wrap',
                description: 'Controls should stack instead of overflowing on small screens.',
                category: 'Bug',
                dueDate: null,
                column: 'in-progress',
                createdAt: '2026-08-16T15:00:00.000Z',
                updatedAt: '2026-08-20T09:00:00.000Z'
            },
            {
                id: 'sample-web-3',
                boardId: 'sample-website',
                title: 'Draft homepage blurb',
                description: 'One sentence on what the board does, plus stack chips.',
                category: 'Task',
                dueDate: '2026-08-22T17:00:00.000Z',
                column: 'done',
                createdAt: '2026-08-12T10:00:00.000Z',
                updatedAt: '2026-08-18T11:45:00.000Z'
            }
        ]
    }
};
