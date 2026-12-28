'use strict';
const startApp = require('../common/main/app-main');
const { Scanner } = require('./plc/scanner');
startApp({ appId: 'kr.local.photo', title: '포토 공정', background: '#1a1814', gpu: false, csvName: '포토공정_센서기록', csvExtra: { key: 'step', label: '단계' }, createPlc: () => new Scanner() });
