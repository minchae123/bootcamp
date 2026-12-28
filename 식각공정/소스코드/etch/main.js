'use strict';
const startApp = require('../common/main/app-main');
const { Chamber } = require('./plc/chamber');
startApp({ appId: 'kr.local.etch', title: '식각 공정', background: '#141617', gpu: false, csvName: '식각공정_센서기록', csvExtra: { key: 'step', label: '단계' }, createPlc: () => new Chamber() });
