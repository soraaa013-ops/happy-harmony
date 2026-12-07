const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const dayLabels = ['一', '二', '三', '四', '五', '六', '日'];

function localInput(instant) {
  const d = new Date(instant);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 23);
}

export function eventEditor(parent, event = {}) {
  function input(label, type, initial = '') {
    const control = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') control.type = type;
    const container = document.createElement('label');
    container.append(label, control);
    parent.append(container);
    control.value = initial;
    return control;
  }
  function select(label, items, initial) {
    const control = document.createElement('select'),
      container = document.createElement('label');
    for (const [value, text] of items) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = text;
      control.append(opt);
    }
    control.value = initial;
    container.append(label, control);
    parent.append(container);
    return control;
  }

  const title = input('日程标题', 'text', event.title || ''),
    notes = input('备注', 'textarea', event.notes || '');
  const location = input('地点', 'text', event.location || '');
  const kind = select(
    '日程类型',
    [
      ['timed', '指定时间'],
      ['allDay', '全天']
    ],
    event.timing?.kind || 'timed'
  );
  const start = input('开始时间', 'datetime-local'),
    end = input('结束时间', 'datetime-local');
  const zone = input(
    '事件时区',
    'text',
    event.timing?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  function dates() {
    const allDay = kind.value === 'allDay',
      original = event.timing?.kind === kind.value;
    start.type = end.type = allDay ? 'date' : 'datetime-local';
    zone.parentElement.hidden = allDay;
    if (!allDay) start.step = end.step = '0.001';
    if (original) {
      start.value = allDay ? event.timing.startDate : localInput(event.timing.start);
      end.value = allDay ? event.timing.endDate : localInput(event.timing.end);
    }
  }
  kind.onchange = dates;
  dates();
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = '指定时间按本机时区输入。全天日程的结束日期填写最后一天的次日。';
  parent.append(hint);
  const freq = select(
    '重复',
    [
      ['', '不重复'],
      ['daily', '每天'],
      ['weekly', '每周'],
      ['monthly', '每月'],
      ['yearly', '每年']
    ],
    event.recurrence?.frequency || ''
  );
  const interval = input('重复间隔', 'number', event.recurrence?.interval || 1);
  interval.min = '1';
  interval.max = '1000';
  const count = input('重复次数', 'number', event.recurrence?.count ?? '');
  count.min = '1';
  count.max = '10000';
  const until = input('重复至', 'date', event.recurrence?.until || '');
  const weekdays = days.map((day, i) => {
    const box = input('星期' + dayLabels[i], 'checkbox');
    box.checked = event.recurrence?.weekdays?.includes(day) || false;
    return box;
  });
  function repeat() {
    for (const box of weekdays) box.parentElement.hidden = freq.value !== 'weekly';
    for (const box of [interval, count, until]) box.parentElement.hidden = !freq.value;
  }
  freq.onchange = repeat;
  repeat();

  return () => {
    if (!start.value || !end.value || !(start.value < end.value)) throw Error('请选择有效的起止时间');
    const timing =
      kind.value === 'allDay'
        ? { kind: 'allDay', startDate: start.value, endDate: end.value }
        : { kind: 'timed', start: +new Date(start.value), end: +new Date(end.value), timeZone: zone.value.trim() };
    let recurrence = null;
    if (freq.value) {
      if (!interval.checkValidity() || !count.checkValidity() || !+interval.value || (count.value && until.value))
        throw Error('检查重复间隔，并在次数或截止日期中选填一项');
      recurrence = {
        frequency: freq.value,
        interval: +interval.value,
        count: count.value ? +count.value : null,
        until: until.value || null
      };
      if (freq.value === 'weekly') {
        const chosen = days.filter((_, i) => weekdays[i].checked);
        recurrence.weekdays = chosen.length ? chosen : null;
      }
    }
    return {
      title: title.value,
      notes: notes.value || null,
      location: location.value.trim() || null,
      timing,
      recurrence
    };
  };
}
