importScripts('gridmodel.js');

self.onmessage = ({ data }) => {
    try {
        const { id, type, settings, target, direction } = data;
        if (type === 'plan') {
            self.postMessage({ id, type, result: GridModel.plan(settings, target, direction) });
        } else {
            const samples = GridModel.paths(settings, 256);
            self.postMessage({ id, type, result: GridModel.summarize(settings, samples, target, direction) });
        }
    } catch (error) {
        self.postMessage({ id: data.id, error: error.message });
    }
};
