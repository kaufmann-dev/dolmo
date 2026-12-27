import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenScribeConnection, ScribeMessage, SegmentEnd } from '#lib/scribe-connection.ts';
import { FINISH_TIMEOUT_MS, Transcriber } from './transcriber.ts';

vi.mock('#lib/scribe-connection.ts', () => ({ openScribeConnection: vi.fn() }));

const samples = new Float32Array([0.1]);
const settle = () => vi.advanceTimersByTimeAsync(0);

function setup(segmentEnd: SegmentEnd) {
	const events = { heard: vi.fn(), almostEnded: vi.fn(), ended: vi.fn(), failed: vi.fn() };
	const connections: {
		sendAudio: ReturnType<typeof vi.fn>;
		commit: ReturnType<typeof vi.fn>;
		close: ReturnType<typeof vi.fn>;
		receive: (message: ScribeMessage) => void;
		lose: () => void;
	}[] = [];
	const open = vi.fn<OpenScribeConnection>(async (_, { message, closed }) => {
		const connection = {
			sendAudio: vi.fn(),
			commit: vi.fn(),
			close: vi.fn(),
			receive: message,
			lose: closed
		};
		connections.push(connection);
		return connection;
	});
	return { transcriber: new Transcriber(segmentEnd, events, open), events, connections, open };
}

const partial = (text: string, language_code: string | null = null) => ({
	message_type: 'partial_transcript',
	text,
	language_code
});
const committed = (text: string) => ({ message_type: 'committed_transcript', text });

describe('Transcriber', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('reports what it hears and ends when Scribe says so', async () => {
		const { transcriber, events, connections } = setup('automatic');
		transcriber.begin();
		transcriber.send(samples);
		await settle();
		const [scribe] = connections;
		expect(scribe.sendAudio).toHaveBeenCalledWith(samples);

		scribe.receive(partial('Wie viel', 'deu'));
		expect(events.heard).toHaveBeenLastCalledWith('Wie viel', 'de');
		scribe.receive({ message_type: 'eager_end_of_turn', text: 'Wie viel kostet das?' });
		expect(events.almostEnded).toHaveBeenCalledWith('Wie viel kostet das?');
		scribe.receive(committed('Wie viel kostet das?'));
		expect(events.ended).toHaveBeenCalledExactlyOnceWith('Wie viel kostet das?');
	});

	it('adds to the turn when the speaker goes on', async () => {
		const { transcriber, events, connections } = setup('automatic');
		transcriber.begin();
		await settle();
		connections[0].receive(committed('Guten Morgen.'));
		connections[0].receive(partial('Wie geht'));
		expect(events.heard).toHaveBeenLastCalledWith('Guten Morgen. Wie geht', null);
		connections[0].receive(committed('Wie geht es dir?'));
		expect(events.ended).toHaveBeenLastCalledWith('Guten Morgen. Wie geht es dir?');
	});

	it('waits for the text of the last commit when a button ends the turn', async () => {
		const { transcriber, events, connections } = setup('manual');
		transcriber.begin();
		transcriber.send(samples);
		await settle();
		const [scribe] = connections;
		// Scribe ends long segments by itself.
		scribe.receive(committed('One.'));
		expect(events.ended).not.toHaveBeenCalled();

		transcriber.finish();
		await settle();
		transcriber.resume();
		transcriber.finish();
		await settle();
		expect(scribe.commit).toHaveBeenCalledTimes(2);
		scribe.receive(committed('Two.'));
		expect(events.ended).not.toHaveBeenCalled();
		scribe.receive(committed('Three.'));
		expect(events.ended).toHaveBeenCalledExactlyOnceWith('One. Two. Three.');
	});

	it('ends without text when nothing was understood', async () => {
		const { transcriber, events, connections } = setup('automatic');
		transcriber.begin();
		await settle();
		connections[0].receive(committed(''));
		expect(events.ended).not.toHaveBeenCalled();
		transcriber.finish();
		await vi.advanceTimersByTimeAsync(FINISH_TIMEOUT_MS.automatic);
		expect(events.ended).toHaveBeenCalledExactlyOnceWith('');
		expect(connections[0].close).toHaveBeenCalled();
	});

	it('keeps the connection for the next turn, but not one with speech left in it', async () => {
		const { transcriber, connections, events, open } = setup('manual');
		transcriber.begin();
		transcriber.finish();
		await settle();
		connections[0].receive(committed('Hello'));
		transcriber.drop();
		transcriber.begin();
		await settle();
		expect(open).toHaveBeenCalledTimes(1);

		transcriber.drop();
		await settle();
		expect(connections[0].close).toHaveBeenCalledTimes(1);
		transcriber.begin();
		await settle();
		expect(open).toHaveBeenCalledTimes(2);
		connections[0].receive(partial('late'));
		expect(events.heard).not.toHaveBeenCalled();
	});

	it('opens a new connection after an idle one was closed', async () => {
		const { transcriber, events, connections, open } = setup('manual');
		transcriber.begin();
		transcriber.finish();
		await settle();
		connections[0].receive(committed('Hello'));
		transcriber.drop();
		connections[0].lose();
		expect(events.failed).not.toHaveBeenCalled();
		transcriber.begin();
		expect(open).toHaveBeenCalledTimes(2);
	});

	it('reports a connection lost during a turn once', async () => {
		const { transcriber, events, connections } = setup('manual');
		transcriber.begin();
		await settle();
		connections[0].receive({ message_type: 'quota_exceeded', error: 'quota' });
		connections[0].lose();
		expect(events.failed).toHaveBeenCalledExactlyOnceWith('The ElevenLabs credits are used up.');
	});

	it('passes on why the server refused a connection', async () => {
		const { transcriber, events, open } = setup('manual');
		open.mockRejectedValueOnce({ body: { message: 'Check the key.' } });
		transcriber.begin();
		await settle();
		expect(events.failed).toHaveBeenCalledExactlyOnceWith('Check the key.');
	});

	it('reports language_code from eager_end_of_turn and committed_transcript before ending', async () => {
		const { transcriber, events, connections } = setup('automatic');
		transcriber.begin();
		await settle();
		const [scribe] = connections;

		scribe.receive({ message_type: 'eager_end_of_turn', text: 'Hello', language_code: 'eng' });
		expect(events.heard).toHaveBeenLastCalledWith('Hello', 'en');
		expect(events.almostEnded).toHaveBeenCalledWith('Hello');

		scribe.receive({ message_type: 'committed_transcript', text: 'Hallo.', language_code: 'deu' });
		expect(events.heard).toHaveBeenLastCalledWith('Hallo.', 'de');
		expect(events.ended).toHaveBeenLastCalledWith('Hallo.');
	});

	it('ignores undetermined or invalid language codes', async () => {
		const { transcriber, events, connections } = setup('automatic');
		transcriber.begin();
		await settle();
		const [scribe] = connections;

		scribe.receive(partial('Hello', 'eng'));
		scribe.receive(partial('Hello there', 'und'));
		scribe.receive(partial('Hello there now', 'bad_tag_!!!'));
		expect(events.heard).toHaveBeenLastCalledWith('Hello there now', 'en');
	});
});
