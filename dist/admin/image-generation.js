import { escapeHtml as esc } from '../prose.js';
import { createSelectMenu } from './select-menu.js';
const FIXED_BASE_URL = 'https://gptch.cloud/v1';

export const generationFields = `<fieldset class="image-provider" data-ai-settings>
  <legend>AI 封面</legend>
  <label>Base URL <small>固定</small><input name="imageBaseUrl" type="url" value="${FIXED_BASE_URL}" readonly autocomplete="off"></label>
  <label>API Key<input name="imageApiKey" type="password" maxlength="4096" placeholder="输入你的 API Key" autocomplete="off" spellcheck="false"></label>
  <div class="generation-connect"><button type="button" class="soft" data-image-models>获取模型</button><button type="button" class="soft" data-image-save>保存配置</button></div>
  <p class="generation-help" data-model-status role="status">读取已保存配置…</p>
  <div class="generation-select-field"><label for="generation-model">生图模型</label><select id="generation-model" name="imageModel"><option value="">请先获取模型</option><option value="__manual__">手动输入模型 ID</option></select></div>
  <label data-manual-model hidden>模型 ID<input name="imageManualModel" maxlength="200" placeholder="输入服务商提供的文生图模型 ID" autocomplete="off"></label>
  <div class="generation-select-field"><label for="generation-size">生成规格</label><select id="generation-size" name="imageSize"><option value="2560x3840">4K 竖版 · 2560 × 3840</option><option value="2048x3072">3K 竖版 · 2048 × 3072</option><option value="1024x1536">竖版 · 1024 × 1536</option></select></div>
  <p class="generation-help">默认 2:3、1 张、高质量。所选模型须支持对应尺寸。提交后可关闭窗口，完成后自动上架。</p>
</fieldset>`;

export function bindGenerationForm(form, api, { hasCover = false } = {}) {
  const fields = form.elements;
  const provider = form.querySelector('[data-ai-settings]');
  const manual = form.querySelector('[data-manual-cover]');
  const status = form.querySelector('[data-model-status]');
  const submit = form.querySelector('[type=submit]');
  const modelButton = form.querySelector('[data-image-models]');
  const saveButton = form.querySelector('[data-image-save]');
  const dropdowns = [createSelectMenu(fields.imageModel), createSelectMenu(fields.imageSize)];
  let saved = { hasKey: false }, dirty = false, loading = false;
  const ai = () => fields.coverMode.value === 'ai';
  const post = (path, data) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  function settings() {
    return {
      baseUrl: FIXED_BASE_URL, apiKey: fields.imageApiKey.value.trim(),
      model: fields.imageModel.value === '__manual__' ? fields.imageManualModel.value.trim() : fields.imageModel.value,
      size: fields.imageSize.value,
    };
  }
  function mode() {
    const generated = ai(), manualModel = fields.imageModel.value === '__manual__';
    provider.hidden = provider.disabled = !generated;
    manual.hidden = generated;
    fields.cover.disabled = generated;
    fields.cover.required = !generated && !hasCover;
    fields.imageBaseUrl.required = generated;
    fields.imageApiKey.required = generated && !saved.hasKey;
    fields.imageModel.required = generated;
    fields.imageManualModel.required = generated && manualModel;
    form.querySelector('[data-manual-model]').hidden = !manualModel;
    const preview = form.querySelector('.book-preview');
    if (preview) preview.hidden = generated || !form.querySelector('.cover-preview img');
    submit.textContent = generated ? '生成封面并上架' : '保存';
    dropdowns.forEach(dropdown => dropdown.sync());
  }
  function selectSaved(model) {
    if (model && ![...fields.imageModel.options].some(option => option.value === model)) {
      const option = new Option(model, model);
      fields.imageModel.add(option, fields.imageModel.options.length - 1);
    }
    fields.imageModel.value = model || '';
  }
  provider.addEventListener('input', () => { dirty = true; });
  form.querySelectorAll('[name=coverMode]').forEach(radio => radio.addEventListener('change', mode));
  fields.imageModel.addEventListener('change', mode);
  modelButton.onclick = async () => {
    if (loading) return;
    loading = true;
    modelButton.disabled = saveButton.disabled = true;
    status.textContent = '正在获取模型列表…';
    try {
      const current = settings().model;
      const result = await post('admin/image-generation/models', settings());
      if (!form.isConnected) return;
      fields.imageModel.replaceChildren(new Option('请选择文生图模型', ''));
      for (const model of [...result.models].sort((a, b) => Number(b.image) - Number(a.image) || a.id.localeCompare(b.id))) {
        fields.imageModel.add(new Option(model.id + (model.image ? '' : '（未确认生图能力）'), model.id));
      }
      fields.imageModel.add(new Option('手动输入模型 ID', '__manual__'));
      selectSaved(current || (result.models.find(model => model.image)?.id ?? ''));
      status.textContent = `返回 ${result.total} 个模型，识别出 ${result.imageCount} 个可能支持生图。请选择服务商确认支持文生图的模型。`;
      mode();
    } catch (error) { if (form.isConnected) status.textContent = error.message; }
    finally { loading = false; modelButton.disabled = saveButton.disabled = false; }
  };
  saveButton.onclick = async () => {
    if (loading) return;
    loading = true;
    saveButton.disabled = modelButton.disabled = true;
    try {
      saved = await post('admin/image-generation/settings', settings());
      if (!form.isConnected) return;
      fields.imageApiKey.value = '';
      fields.imageApiKey.placeholder = '已保存，留空使用已保存的 Key';
      status.textContent = '配置已保存。API Key 已加密，不会在页面中回显。';
      mode();
    } catch (error) { if (form.isConnected) status.textContent = error.message; }
    finally { loading = false; saveButton.disabled = modelButton.disabled = false; }
  };
  api('admin/image-generation/settings').then(config => {
    if (!form.isConnected) return;
    saved = config;
    if (!dirty) {
      fields.imageBaseUrl.value = FIXED_BASE_URL;
      fields.imageSize.value = config.size;
      selectSaved(config.model);
    }
    if (config.hasKey) fields.imageApiKey.placeholder = '已保存，留空使用已保存的 Key';
    status.textContent = config.hasKey ? '已读取保存的配置，可直接生成或重新获取模型。' : '填写 API Key，然后获取模型。Base URL 已固定。';
    mode();
  }).catch(error => { if (form.isConnected) status.textContent = error.message; });
  mode();
  return { isAI: ai, settings };
}

const labels = { queued: '排队中', generating: '生成中', saving: '保存与上架中', succeeded: '已上架', failed: '失败', interrupted: '结果待确认', cancelled: '已取消' };
const activeStates = new Set(['queued', 'generating', 'saving']);

export function createGenerationTasks({ api, onUpdate, onError }) {
  const tray = document.createElement('section');
  tray.className = 'generation-tray';
  tray.hidden = true;
  tray.innerHTML = `<button class="generation-toggle" type="button" aria-expanded="false" aria-controls="generation-jobs">封面任务 <span data-job-count>0</span></button>
    <div class="generation-jobs" id="generation-jobs" hidden><header><strong>封面生成任务</strong><button type="button" data-jobs-refresh>刷新</button></header><p class="generation-help">关闭弹窗或页面不会取消任务。服务器会继续生成，完成后自动上架。</p><div data-job-list></div></div>`;
  document.body.append(tray);
  const toggle = tray.querySelector('.generation-toggle'), panel = tray.querySelector('.generation-jobs');
  const known = new Map();
  let started = false, timer, fetching = false;
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) refresh();
  };
  function render(jobs) {
    tray.querySelector('[data-job-count]').textContent = String(jobs.filter(job => activeStates.has(job.status)).length);
    tray.querySelector('[data-job-list]').innerHTML = jobs.length ? jobs.map(job => `<article class="generation-job">
      <div><strong>${esc(job.title)}</strong><span class="job-state" data-state="${esc(job.status)}">${esc(labels[job.status] || job.status)}</span></div>
      ${job.error ? `<p class="job-error">${esc(job.error)}</p>` : ''}
      <div class="job-actions">${job.status === 'queued' ? `<button type="button" data-job="${esc(job.id)}" data-job-action="cancel">取消排队</button>` : ''}
      ${job.canResume ? `<button type="button" data-job="${esc(job.id)}" data-job-action="resume">重试保存（不重新生图）</button>` : ''}
      ${['failed', 'interrupted'].includes(job.status) ? `<button type="button" data-job="${esc(job.id)}" data-job-action="retry">重新生成（可能再次计费）</button>` : ''}
      ${job.resultImage ? `<a href="${esc(job.resultImage)}" target="_blank" rel="noopener">查看生成原图 ↗</a>` : ''}
      ${job.groupId ? `<a href="#reading/${esc(job.groupId)}">在书架中查看 ↗</a>` : ''}</div></article>`).join('') : '<p class="generation-help">暂无生成任务。</p>';
  }
  async function refresh() {
    if (!started || fetching) return;
    fetching = true;
    clearTimeout(timer);
    let delay = 15000;
    try {
      const { jobs } = await api('admin/image-generation/jobs');
      if (!started) return;
      const completed = jobs.filter(job => job.status === 'succeeded' && known.has(job.id) && known.get(job.id) !== 'succeeded');
      jobs.forEach(job => known.set(job.id, job.status));
      render(jobs);
      await onUpdate({ jobs, completed });
      delay = jobs.some(job => activeStates.has(job.status)) ? 3000 : 15000;
    } catch { /* A closed session or brief network loss must not interrupt editing. */ }
    finally {
      fetching = false;
      if (started) timer = setTimeout(refresh, delay);
    }
  }
  tray.querySelector('[data-jobs-refresh]').onclick = refresh;
  tray.addEventListener('click', async event => {
    const button = event.target.closest('[data-job-action]');
    if (!button) return;
    button.disabled = true;
    try {
      const result = await api('admin/image-generation/jobs/' + button.dataset.job, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: button.dataset.jobAction }),
      });
      known.set(result.job.id, result.job.status);
      await refresh();
    } catch (error) { onError(error.message); }
    finally { if (button.isConnected) button.disabled = false; }
  });
  document.addEventListener('cover-job-created', event => {
    known.set(event.detail.id, event.detail.status);
    refresh();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  document.addEventListener('close', () => { queueMicrotask(refresh); }, true);
  return {
    start() { if (!started) { started = true; tray.hidden = false; refresh(); } },
    stop() { started = false; tray.hidden = true; panel.hidden = true; clearTimeout(timer); known.clear(); },
  };
}
