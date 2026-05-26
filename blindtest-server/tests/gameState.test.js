const GameState = require('../gameState');

const cfg = { pointsPerRound: 1, allowRebuzz: true, roundTimeout: 30 };

describe('GameState — état initial', () => {
  test('state est waiting, round à 0, scores vide', () => {
    const gs = new GameState(cfg);
    expect(gs.state).toBe('waiting');
    expect(gs.round).toBe(0);
    expect(gs.scores).toEqual({});
    expect(gs.winner).toBeNull();
  });
});

describe('GameState — arm()', () => {
  test('depuis waiting passe à armed et incrémente le round', () => {
    const gs = new GameState(cfg);
    expect(gs.arm()).toBe(true);
    expect(gs.state).toBe('armed');
    expect(gs.round).toBe(1);
  });

  test('depuis scoring passe à armed', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    expect(gs.arm()).toBe(true);
    expect(gs.state).toBe('armed');
    expect(gs.round).toBe(2);
  });

  test('depuis buzzed échoue et laisse l\'état inchangé', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.arm()).toBe(false);
    expect(gs.state).toBe('buzzed');
  });

  test('réinitialise winner et buzzTime', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.arm();
    expect(gs.winner).toBeNull();
    expect(gs.buzzTime).toBeNull();
  });
});

describe('GameState — buzz()', () => {
  test('ignoré hors état armed — retourne null', () => {
    const gs = new GameState(cfg);
    expect(gs.buzz('P1', 'Alice')).toBeNull();
    expect(gs.state).toBe('waiting');
  });

  test('en état armed désigne le gagnant et passe à buzzed', () => {
    const gs = new GameState(cfg);
    gs.arm();
    const result = gs.buzz('P1', 'Alice');
    expect(result).toEqual({ winner: 'P1', name: 'Alice' });
    expect(gs.state).toBe('buzzed');
    expect(gs.winner).toBe('P1');
    expect(gs.buzzTime).not.toBeNull();
  });

  test('deuxième buzz ignoré — le premier gagnant est conservé', () => {
    const gs = new GameState(cfg);
    gs.arm();
    gs.buzz('P1', 'Alice');
    expect(gs.buzz('P2', 'Bob')).toBeNull();
    expect(gs.winner).toBe('P1');
  });
});

describe('GameState — correct()', () => {
  test('ajoute pointsPerRound au gagnant et passe à scoring', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.correct()).toBe(true);
    expect(gs.state).toBe('scoring');
    expect(gs.scores['P1']).toBe(1);
  });

  test('ignoré hors état buzzed', () => {
    const gs = new GameState(cfg);
    expect(gs.correct()).toBe(false);
  });

  test('cumule les points sur plusieurs manches', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    expect(gs.scores['P1']).toBe(2);
  });
});

describe('GameState — wrong()', () => {
  test('avec allowRebuzz=true repasse à armed', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.wrong()).toBe(true);
    expect(gs.state).toBe('armed');
  });

  test('avec allowRebuzz=false passe à scoring', () => {
    const gs = new GameState({ ...cfg, allowRebuzz: false });
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.wrong()).toBe(true);
    expect(gs.state).toBe('scoring');
  });

  test('ignoré hors état buzzed', () => {
    const gs = new GameState(cfg);
    expect(gs.wrong()).toBe(false);
  });
});

describe('GameState — pause()', () => {
  test('depuis armed passe à waiting', () => {
    const gs = new GameState(cfg);
    gs.arm();
    expect(gs.pause()).toBe(true);
    expect(gs.state).toBe('waiting');
  });

  test('ignoré hors état armed', () => {
    const gs = new GameState(cfg);
    expect(gs.pause()).toBe(false);
  });
});

describe('GameState — reset()', () => {
  test('remet state, round, scores et winner à zéro', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.reset();
    expect(gs.state).toBe('waiting');
    expect(gs.round).toBe(0);
    expect(gs.scores).toEqual({});
    expect(gs.winner).toBeNull();
  });
});

describe('GameState — registerPlayer()', () => {
  test('initialise le score à 0', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    expect(gs.scores['P1']).toBe(0);
  });

  test('ne réinitialise pas un joueur déjà inscrit', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.registerPlayer('P1');
    expect(gs.scores['P1']).toBe(1);
  });
});

describe('GameState — getScores()', () => {
  test('retourne une copie, pas une référence', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    const scores = gs.getScores();
    scores['P1'] = 999;
    expect(gs.scores['P1']).toBe(0);
  });
});
