---
name: Local model runtime
description: Non-obvious limitations of Human's bundled TensorFlow runtime and its Node smoke-test environment
---

Use TensorFlow's function APIs rather than chaining methods on tensors when using Human's self-contained browser bundle.

**Why:** Human's slim TensorFlow build exposes types that include Tensor methods but does not register all chained operations at runtime. Typechecking passes while inference fails. The model-level smoke test caught this mismatch.

**How to apply:** Use operations such as `tf.cast`, `tf.div` and `tf.expandDims` explicitly. Exercise actual model inference after changing preprocessing; static checks alone are insufficient.

The browser bundle is not directly interchangeable with its native Node bundle.

**Why:** Package exports select a different build in Node, while the browser build stubs Node utilities. Running that build in Node requires a browser fetch/encoding platform adapter and tensor inputs.

**How to apply:** Keep runtime adaptation confined to the model smoke-test harness. Do not add fake browser globals to shipped application code, and do not mistake this smoke test for installed-extension browser verification.
