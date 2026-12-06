// 차트 공통 (Chart.js CDN)
window.Charts = (function () {
  if (window.Chart) {
    Chart.defaults.font.family = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif';
    Chart.defaults.color = '#6b7486';
  }

  // 스냅샷 목록 → 통화 모드별 시계열. 과거 USD·혼합 모드는 items 에서 재계산합니다 (16·21항).
  async function snapshotSeries(snaps, mode) {
    const labels = snaps.map(s => s.snapshot_date);
    if (mode === 'KRW') {
      return { labels, series: [
        { label: '평가금액', cur: 'KRW', data: snaps.map(s => s.total_value_krw) },
        { label: '투자금액', cur: 'KRW', data: snaps.map(s => s.total_invested_krw), dashed: true }
      ] };
    }
    const models = await Promise.all(snaps.map(async s => Calc.buildSnapshotModel(await DataService.getSnapshotItems(s.id))));
    if (mode === 'USD') {
      return { labels, series: [
        { label: '평가금액', cur: 'USD', data: models.map(m => (m.fx ? m.total.valK / m.fx : 0)) },
        { label: '투자금액', cur: 'USD', data: models.map(m => (m.fx ? m.total.invK / m.fx : 0)), dashed: true }
      ] };
    }
    if (mode === 'GOLD') { // 금환산: 날짜마다 그날 국제 금시세로 계산한 금 무게(g) — 스냅샷에 저장된 금시세 우선
      const xaus = await Promise.all(snaps.map(s => s.xau_usd || DataService.xauOn(s.snapshot_date)));
      const g = (m, i) => (xaus[i] ? Calc.view(m.total, 'GOLD', m.fx, xaus[i]).parts[0] : null);
      return { labels, series: [
        { label: '평가금액 (금 g)', cur: 'XAU', data: models.map((m, i) => { const p = g(m, i); return p ? p.val : null; }) },
        { label: '투자금액 (금 g)', cur: 'XAU', data: models.map((m, i) => { const p = g(m, i); return p ? p.inv : null; }), dashed: true }
      ] };
    }
    return { labels, series: [
      { label: '한국자산 평가 (₩)', cur: 'KRW', data: models.map(m => m.total.kr.val) },
      { label: '한국자산 투자 (₩)', cur: 'KRW', data: models.map(m => m.total.kr.inv), dashed: true },
      { label: '미국자산 평가 ($)', cur: 'USD', data: models.map(m => m.total.us.val), axis: 'y1' },
      { label: '미국자산 투자 ($)', cur: 'USD', data: models.map(m => m.total.us.inv), axis: 'y1', dashed: true }
    ] };
  }

  const tick = cur => v => {
    if (cur === 'USD') return '$' + Fmt.plain(v);
    if (cur === 'XAU') return Fmt.plain(v) + 'g';
    return Math.abs(v) >= 1e8 ? '₩' + Fmt.plain(v / 1e8, 2) + '억' : Math.abs(v) >= 1e4 ? '₩' + Fmt.plain(v / 1e4) + '만' : '₩' + Fmt.plain(v);
  };
  const palette = ['#2453d6', '#8fa6e8', '#17a589', '#8fd1c4'];

  function trend(canvasId, { labels, series }) {
    const hasY1 = series.some(s => s.axis === 'y1');
    const y0cur = (series.find(s => s.axis !== 'y1') || {}).cur || 'KRW';
    return UI.chart(canvasId, {
      type: 'line',
      data: {
        labels,
        datasets: series.map((s, i) => ({
          label: s.label, data: s.data, yAxisID: s.axis || 'y',
          borderColor: palette[i % palette.length], backgroundColor: palette[i % palette.length],
          borderWidth: s.dashed ? 1.5 : 2, borderDash: s.dashed ? [5, 4] : [], pointRadius: 0, tension: 0.15
        }))
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 14, boxHeight: 2 } },
          tooltip: { callbacks: { label: c => `${c.dataset.label}: ${Fmt.money(c.parsed.y, series[c.datasetIndex].cur)}` } }
        },
        scales: {
          x: { ticks: { maxTicksLimit: 8, callback: function (v) { return Fmt.md(this.getLabelForValue(v)); } }, grid: { display: false } },
          y: { ticks: { callback: tick(y0cur) }, grid: { color: '#eef1f5' } },
          ...(hasY1 ? { y1: { position: 'right', ticks: { callback: tick('USD') }, grid: { display: false } } } : {})
        }
      }
    });
  }

  // 자산군 비중 도넛: 조각 안에 '이름 + 비중' 표시. 조각이 작으면 글자를 생략하고 마우스를 올리면 전체가 보입니다.
  function doughnut(canvasId, labels, values, colors) {
    const total = values.reduce((a, b) => a + b, 0);
    const share = v => (total ? (v / total) * 100 : 0);
    const sliceLabels = {
      id: 'sliceLabels',
      afterDatasetsDraw(chart) {
        const { ctx } = chart;
        chart.getDatasetMeta(0).data.forEach((arc, i) => {
          const p = share(values[i]);
          if (p < 5) return; // 작은 조각은 툴팁으로만
          const { x, y } = arc.tooltipPosition();
          ctx.save();
          ctx.fillStyle = '#fff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.shadowColor = 'rgba(0,0,0,.35)';
          ctx.shadowBlur = 3;
          ctx.font = '600 12px "Pretendard","Malgun Gothic",sans-serif';
          ctx.fillText(labels[i], x, y - 7);
          ctx.font = '500 11.5px "Pretendard","Malgun Gothic",sans-serif';
          ctx.fillText(Fmt.weight(p), x, y + 8);
          ctx.restore();
        });
      }
    };
    return UI.chart(canvasId, {
      type: 'doughnut',
      data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 1, borderColor: '#fff' }] },
      plugins: [sliceLabels],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, cutout: '45%',
        plugins: {
          legend: {
            position: 'right',
            labels: {
              boxWidth: 12,
              generateLabels: chart => Chart.overrides.doughnut.plugins.legend.labels.generateLabels(chart)
                .map(l => ({ ...l, text: `${labels[l.index]}  ${Fmt.weight(share(values[l.index]))}` }))
            }
          },
          tooltip: { callbacks: { label: c => ` ${c.label}: ${Fmt.weight(share(c.parsed))} (${Fmt.krw(c.parsed)})` } }
        }
      }
    });
  }

  // 자산군 비중 추이 (당시 분류). 원화환산 = ₩ 누적, 달러환산 = 당시 환율로 나눈 $ 누적.
  // part (혼합 모드): 'kr' = 원화 자산(₩)만, 'us' = 달러 자산($)만 따로 그립니다. 툴팁 비중은 그 차트 안에서의 비중.
  function groupShare(canvasId, snaps, models, mode, part) {
    const labels = snaps.map(s => s.snapshot_date);
    const cur = part === 'us' || (!part && mode === 'USD') ? 'USD' : !part && mode === 'GOLD' ? 'XAU' : 'KRW';
    const valueOf = (m, code) => {
      const a = m.groups[code].agg;
      if (part === 'kr') return a.kr.val;
      if (part === 'us') return a.us.val;
      if (cur === 'XAU') return m.gold ? Calc.toGram(a.uv, m.gold) : 0; // 금환산: 그날 국제 금시세로 계산한 g
      return cur === 'USD' ? (m.fx ? a.valK / m.fx : 0) : a.valK;
    };
    const shareOf = (i, code) => {
      const tot = Groups.codes.reduce((s, c) => s + valueOf(models[i], c), 0);
      return tot ? (valueOf(models[i], code) / tot) * 100 : 0;
    };
    // 영역 오른쪽 바깥에 자산군 이름: 마지막 날짜에서 그 영역의 가운데 높이에 맞추고, 겹치면 위아래로 벌린 뒤 짧은 선으로 이어 줌
    const bandLabels = {
      id: 'bandLabels',
      afterDatasetsDraw(chart) {
        const { ctx, chartArea, scales } = chart;
        const n = labels.length - 1;
        if (n < 0) return;
        const items = [];
        let below = scales.y.getPixelForValue(0);
        chart.data.datasets.forEach((ds, i) => {
          if (!chart.isDatasetVisible(i)) return;
          const pt = chart.getDatasetMeta(i).data[n];
          if (!pt) return;
          const top = pt.y;
          if (+ds.data[n] > 0) items.push({ text: ds.label, color: ds.borderColor, mid: (top + below) / 2 });
          below = top;
        });
        items.sort((a, b) => b.mid - a.mid); // 아래(큰 y)부터
        const GAP = 14, lo = chartArea.bottom - 6, hi = chartArea.top + 6;
        items.forEach((it, k) => { it.y = Math.min(it.mid, k ? items[k - 1].y - GAP : lo); });
        const short = items.length ? hi - items[items.length - 1].y : 0; // 위로 넘치면 아래로 되밀기
        if (short > 0) for (let k = items.length - 1; k >= 0; k--) items[k].y = Math.max(items[k].y, k === items.length - 1 ? hi : items[k + 1].y + GAP);
        ctx.save();
        ctx.font = '600 12px "Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const x0 = chartArea.right + 2, xt = chartArea.right + 12;
        items.forEach(it => {
          ctx.strokeStyle = it.color;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x0, it.mid); ctx.lineTo(xt - 3, it.y); ctx.stroke();
          ctx.fillStyle = it.color;
          ctx.fillText(it.text, xt, it.y);
        });
        ctx.restore();
      }
    };
    return UI.chart(canvasId, {
      type: 'line',
      plugins: [bandLabels],
      data: {
        labels,
        datasets: Groups.list.map(g => ({
          label: g.name, code: g.code, fill: true, pointRadius: 0, borderWidth: 1, tension: 0.1,
          borderColor: g.color, backgroundColor: g.color + 'b3',
          data: models.map(m => valueOf(m, g.code))
        }))
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        layout: { padding: { right: 74 } }, // 오른쪽 자산군 이름 자리
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false }, // 오른쪽에 자산군 이름을 적으므로 아래 범례는 없음
          tooltip: { callbacks: { label: c => {
            const w = Fmt.weight(shareOf(c.dataIndex, c.dataset.code));
            return ` ${c.dataset.label}: ${Fmt.money(c.parsed.y, cur)} (${w})`;
          } } }
        },
        scales: {
          x: { ticks: { maxTicksLimit: 8, callback: function (v) { return Fmt.md(this.getLabelForValue(v)); } }, grid: { display: false } },
          y: { stacked: true, min: 0, ticks: { callback: tick(cur) }, grid: { color: '#eef1f5' } }
        }
      }
    });
  }

  // 이력: 총액 · 자산군별 평가금액 추이 (선). series = [{ code, label, color, data, total? }], cur = 표시 통화, hidden = 숨길 code 목록
  //   라벨은 'YYYY-MM-DD' (맨 끝 '현재' 점은 'YYYY-MM-DD 현재')
  function groupLines(canvasId, labels, series, cur, hidden = []) {
    // 선 오른쪽 끝 위에 이름 표시 (보이는 선만, 겹치면 위아래로 벌림)
    const endLabels = {
      id: 'endLabels',
      afterDatasetsDraw(chart) {
        const { ctx, chartArea } = chart;
        const items = [];
        chart.data.datasets.forEach((ds, i) => {
          if (!chart.isDatasetVisible(i)) return;
          const pts = chart.getDatasetMeta(i).data;
          let k = ds.data.length - 1;
          while (k >= 0 && ds.data[k] == null) k--;
          if (k < 0 || !pts[k]) return;
          items.push({ text: ds.label, color: ds.borderColor, x: pts[k].x, y: pts[k].y - 7 });
        });
        items.sort((a, b) => a.y - b.y);
        const GAP = 15;
        for (let i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < GAP) items[i].y = items[i - 1].y + GAP;
        const over = items.length ? items[items.length - 1].y - (chartArea.bottom - 2) : 0;
        if (over > 0) items.forEach(it => { it.y -= over; });
        items.forEach(it => { if (it.y < chartArea.top + 10) it.y = chartArea.top + 10; });
        ctx.save();
        ctx.font = '600 12px "Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.strokeStyle = window.Theme ? Theme.c('#ffffff') : '#fff'; // 글자 테두리 = 패널 색
        items.forEach(it => {
          ctx.strokeText(it.text, it.x, it.y);
          ctx.fillStyle = it.color;
          ctx.fillText(it.text, it.x, it.y);
        });
        ctx.restore();
      }
    };
    return UI.chart(canvasId, {
      type: 'line',
      plugins: [endLabels],
      data: {
        labels,
        datasets: series.map(s => ({
          label: s.label, code: s.code, data: s.data, hidden: hidden.includes(s.code),
          borderColor: s.color, backgroundColor: s.color,
          borderWidth: s.total ? 2.6 : 1.8, pointRadius: labels.length <= 31 ? 2 : 0, pointHoverRadius: 4, tension: 0.15, spanGaps: true
        }))
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false }, // 위쪽 체크박스가 범례 역할
          tooltip: {
            itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
            callbacks: { label: c => `${c.dataset.label}: ${Fmt.money(c.parsed.y, cur)}` }
          }
        },
        scales: {
          x: { ticks: { maxTicksLimit: 8, callback: function (v) { const l = this.getLabelForValue(v); return /현재/.test(l) ? '현재' : Fmt.md(l); } }, grid: { display: false } },
          y: { ticks: { callback: tick(cur) }, grid: { color: '#eef1f5' } }
        }
      }
    });
  }

  return { snapshotSeries, trend, doughnut, groupShare, groupLines };
})();
