class GameState {
  constructor(config) {
    this.config = config;
    this.state = 'waiting';
    this.round = 0;
    this.scores = {};
    this.winner = null;
    this.winnerName = null;
    this.buzzTime = null;
  }

  registerPlayer(playerId) {
    if (!(playerId in this.scores)) {
      this.scores[playerId] = 0;
    }
  }

  arm() {
    if (this.state !== 'waiting' && this.state !== 'scoring') return false;
    this.state = 'armed';
    this.round++;
    this.winner = null;
    this.winnerName = null;
    this.buzzTime = null;
    return true;
  }

  buzz(playerId, playerName) {
    if (this.state !== 'armed') return null;
    this.state = 'buzzed';
    this.winner = playerId;
    this.winnerName = playerName;
    this.buzzTime = Date.now();
    return { winner: playerId, name: playerName };
  }

  correct() {
    if (this.state !== 'buzzed') return false;
    this.scores[this.winner] = (this.scores[this.winner] || 0) + this.config.pointsPerRound;
    this.state = 'scoring';
    return true;
  }

  wrong() {
    if (this.state !== 'buzzed') return false;
    this.state = this.config.allowRebuzz ? 'armed' : 'scoring';
    return true;
  }

  pause() {
    if (this.state !== 'armed') return false;
    this.state = 'waiting';
    return true;
  }

  reset() {
    this.state = 'waiting';
    this.round = 0;
    this.scores = {};
    this.winner = null;
    this.winnerName = null;
    this.buzzTime = null;
    return true;
  }

  getScores() {
    return { ...this.scores };
  }
}

module.exports = GameState;
