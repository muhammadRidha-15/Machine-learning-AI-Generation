"""
Tests for core/kernel.py — TICKET-502

Seams under test:
- PythonKernel.execute: matplotlib figure auto-capture -> 'data:image/png;base64,...'
- PythonKernel._ensure_model_context: safety net fallback saat 'model' belum ada
- PythonKernel.execute: plots key selalu ada di return dict
"""

import os
import sys
import pytest
import pandas as pd
import matplotlib
matplotlib.use('Agg')

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.kernel import PythonKernel


@pytest.fixture
def csv_with_target(tmp_path):
    csv_file = tmp_path / "sample.csv"
    df = pd.DataFrame({
        "age": [20, 25, 30, 35, 40, 22, 28, 33, 38, 45],
        "score": [80.5, 90.0, 75.5, 88.0, 92.5, 70.0, 85.0, 78.0, 91.0, 60.0],
        "label": [0, 1, 0, 1, 1, 0, 1, 0, 1, 0],
    })
    df.to_csv(csv_file, index=False)
    return str(csv_file)


@pytest.fixture
def kernel(csv_with_target):
    k = PythonKernel(session_id="test-502", csv_path=csv_with_target)
    k.target_column = "label"
    return k


class TestMatplotlibAutoCapture:
    def test_plot_captured_as_data_uri(self, kernel):
        code = (
            "import matplotlib.pyplot as plt\n"
            "plt.figure()\n"
            "plt.plot([1, 2, 3], [4, 5, 6])\n"
        )
        result = kernel.execute(code)
        assert result['success'] is True
        assert 'plots' in result
        assert len(result['plots']) == 1
        assert result['plots'][0].startswith('data:image/png;base64,')

    def test_no_plot_returns_empty_list(self, kernel):
        result = kernel.execute("x = 1 + 1")
        assert result['success'] is True
        assert 'plots' in result
        assert result['plots'] == []

    def test_figure_closed_after_capture(self, kernel):
        import matplotlib.pyplot as plt
        plt.close('all')
        code = (
            "import matplotlib.pyplot as plt\n"
            "plt.figure()\n"
            "plt.plot([0, 1], [0, 1])\n"
        )
        kernel.execute(code)
        assert len(plt.get_fignums()) == 0

    def test_multiple_figures_captured(self, kernel):
        code = (
            "import matplotlib.pyplot as plt\n"
            "fig1, ax1 = plt.subplots()\n"
            "ax1.plot([1, 2], [3, 4])\n"
            "fig2, ax2 = plt.subplots()\n"
            "ax2.bar([1, 2], [3, 4])\n"
        )
        result = kernel.execute(code)
        assert result['success'] is True
        assert len(result['plots']) >= 1
        for p in result['plots']:
            assert p.startswith('data:image/png;base64,')


class TestEnsureModelContext:
    def test_model_created_when_missing(self, kernel):
        assert 'model' not in kernel.globals_dict or kernel.globals_dict.get('model') is None
        kernel._ensure_model_context()
        assert 'model' in kernel.globals_dict
        assert kernel.globals_dict['model'] is not None

    def test_x_train_x_test_created(self, kernel):
        kernel._ensure_model_context()
        assert 'X_train' in kernel.globals_dict
        assert 'X_test' in kernel.globals_dict
        assert 'y_train' in kernel.globals_dict
        assert 'y_test' in kernel.globals_dict

    def test_x_train_x_test_disjoint_when_no_split_set(self, kernel):
        kernel._ensure_model_context()
        X_train = kernel.globals_dict['X_train']
        X_test = kernel.globals_dict['X_test']
        # Must be disjoint indices
        assert set(X_train.index).isdisjoint(set(X_test.index))
        assert len(X_train) == 8
        assert len(X_test) == 2
        assert len(X_train) + len(X_test) == 10

    def test_split_set_respected_when_present(self, tmp_path):
        csv_file = tmp_path / "with_split.csv"
        df = pd.DataFrame({
            "age": [20, 25, 30, 35, 40, 22, 28, 33, 38, 45],
            "score": [80.5, 90.0, 75.5, 88.0, 92.5, 70.0, 85.0, 78.0, 91.0, 60.0],
            "label": [0, 1, 0, 1, 1, 0, 1, 0, 1, 0],
            "split_set": ["train", "train", "train", "train", "train", "train", "train", "test", "test", "test"]
        })
        df.to_csv(csv_file, index=False)
        k = PythonKernel(session_id="test-split", csv_path=str(csv_file))
        k.target_column = "label"
        k._ensure_model_context()
        assert len(k.globals_dict['X_train']) == 7
        assert len(k.globals_dict['X_test']) == 3
        assert set(k.globals_dict['X_train'].index).isdisjoint(set(k.globals_dict['X_test'].index))

    def test_id_and_target_derivatives_excluded(self, tmp_path):
        csv_file = tmp_path / "with_ids.csv"
        df = pd.DataFrame({
            "student_id": [f"STD_{i}" for i in range(10)],
            "id": list(range(10)),
            "user_id": list(range(100, 110)),
            "id_card": [f"C_{i}" for i in range(10)],
            "final_grade": ["A", "B", "A", "C", "B", "A", "B", "C", "A", "B"],
            "study_hours": [2.5, 3.0, 5.5, 1.0, 4.0, 6.0, 2.0, 3.5, 5.0, 4.5],
            "exam_score": [75.0, 82.0, 95.0, 60.0, 88.0, 98.0, 70.0, 80.0, 92.0, 85.0]
        })
        df.to_csv(csv_file, index=False)
        k = PythonKernel(session_id="test-ids", csv_path=str(csv_file))
        k.target_column = "exam_score"
        k._ensure_model_context()
        feature_cols = k.globals_dict['feature_cols']
        assert "study_hours" in feature_cols
        assert "student_id" not in feature_cols
        assert "id" not in feature_cols
        assert "user_id" not in feature_cols
        assert "id_card" not in feature_cols
        assert "final_grade" not in feature_cols
        assert "exam_score" not in feature_cols

    def test_fallback_with_categorical_features(self, tmp_path):
        csv_file = tmp_path / "with_cats.csv"
        df = pd.DataFrame({
            "gender": ["M", "F", "F", "M", "F", "M", "F", "M", "F", "M"],
            "city": ["NY", "LA", "NY", "CHI", "LA", "NY", "CHI", "LA", "NY", "CHI"],
            "score": [80.5, 90.0, 75.5, 88.0, 92.5, 70.0, 85.0, 78.0, 91.0, 60.0],
            "label": [0, 1, 0, 1, 1, 0, 1, 0, 1, 0],
        })
        df.to_csv(csv_file, index=False)
        k = PythonKernel(session_id="test-cats", csv_path=str(csv_file))
        k.target_column = "label"
        k._ensure_model_context()
        assert k.globals_dict.get('model') is not None

    def test_small_dataset_fallback(self, tmp_path):
        csv_file = tmp_path / "tiny.csv"
        df = pd.DataFrame({
            "age": [20, 25, 30],
            "label": [0, 1, 0]
        })
        df.to_csv(csv_file, index=False)
        k = PythonKernel(session_id="test-tiny", csv_path=str(csv_file))
        k.target_column = "label"
        k._ensure_model_context()
        assert len(k.globals_dict['X_train']) == 3
        assert len(k.globals_dict['X_test']) == 3
        assert k.globals_dict.get('model') is not None

    def test_existing_model_not_overwritten(self, kernel):
        from sklearn.ensemble import RandomForestClassifier
        dummy_model = RandomForestClassifier(n_estimators=1)
        kernel.globals_dict['model'] = dummy_model
        kernel._ensure_model_context()
        assert kernel.globals_dict['model'] is dummy_model


class TestMultiFileDataIngestion:
    def test_multi_file_load_and_merge(self, kernel, tmp_path):
        csv2_path = tmp_path / "secondary.csv"
        df2 = pd.DataFrame({
            "age": [20, 25, 30, 35, 40, 22, 28, 33, 38, 45],
            "income": [50000, 60000, 55000, 70000, 80000, 48000, 62000, 58000, 75000, 82000],
        })
        df2.to_csv(csv2_path, index=False)

        load_code = f"import pandas as pd\ndf2 = pd.read_csv(r'{str(csv2_path)}')"
        res1 = kernel.execute(load_code)
        assert res1['success'] is True
        assert 'df2' in kernel.globals_dict
        assert kernel.globals_dict['df2'].shape == (10, 2)

        merge_code = "df = pd.merge(df, df2, on='age', how='inner')"
        res2 = kernel.execute(merge_code)
        assert res2['success'] is True
        assert 'income' in kernel.globals_dict['df'].columns
        assert kernel.globals_dict['df'].shape[1] == 4

    def test_plot_step_works_without_prior_training(self, kernel):
        code = (
            "import matplotlib.pyplot as plt\n"
            "from sklearn.metrics import ConfusionMatrixDisplay\n"
            "import numpy as np\n"
            "y_pred = model.predict(X_test)\n"
            "ConfusionMatrixDisplay.from_predictions(y_test, y_pred)\n"
            "plt.title('Confusion Matrix')\n"
        )
        result = kernel.execute(code)
        assert result['success'] is True
        assert len(result['plots']) >= 1


class TestKernelPreview:
    def test_get_preview_success(self, kernel):
        preview = kernel.get_preview(limit=3, offset=0)
        assert preview is not None
        assert preview["shape"] == [10, 3]
        assert preview["total_rows"] == 10
        assert preview["total_columns"] == 3
        assert preview["limit"] == 3
        assert preview["offset"] == 0
        assert len(preview["data"]) == 3
        assert "age" in preview["columns"]

    def test_get_preview_secondary_df(self, kernel):
        import pandas as pd
        kernel.globals_dict["df2"] = pd.DataFrame({"col_a": [1, 2], "col_b": ["x", "y"]})
        preview = kernel.get_preview(limit=2, offset=0, df_name="df2")
        assert preview is not None
        assert preview["shape"] == [2, 2]
        assert "col_a" in preview["columns"]

    def test_get_preview_none_df(self, kernel):
        kernel.globals_dict["df"] = None
        assert kernel.get_preview() is None

    def test_kernel_reset(self, kernel):
        # Mutate kernel DataFrame by adding a new column
        kernel.execute("df['extra'] = 999")
        assert "extra" in kernel.globals_dict["df"].columns

        # Reset kernel to initial CSV state
        kernel.reset()
        assert "extra" not in kernel.globals_dict["df"].columns
        assert len(kernel.globals_dict["df"]) == 10


class TestHardenedSandbox:
    def test_open_blocked(self, kernel):
        res = kernel.execute("f = open('test.txt', 'w')")
        assert res['success'] is False
        assert "open" in res['stderr']

    def test_eval_blocked(self, kernel):
        res = kernel.execute("x = eval('1 + 1')")
        assert res['success'] is False
        assert "eval" in res['stderr']

    def test_exec_blocked(self, kernel):
        res = kernel.execute("exec('x = 1')")
        assert res['success'] is False
        assert "exec" in res['stderr']

    def test_compile_blocked(self, kernel):
        res = kernel.execute("c = compile('1 + 1', '<string>', 'eval')")
        assert res['success'] is False
        assert "compile" in res['stderr']

    def test_forbidden_import_blocked(self, kernel):
        res = kernel.execute("import os")
        assert res['success'] is False
        assert "dilarang" in res['stderr'] or "forbidden" in res['stderr'].lower()

    def test_safe_import_and_reset(self, kernel):
        res = kernel.execute("import math\nres_sqrt = math.sqrt(25)")
        assert res['success'] is True
        assert kernel.globals_dict.get('res_sqrt') == 5.0
        kernel.reset()
        res_after = kernel.execute("f = open('test.txt', 'w')")
        assert res_after['success'] is False
        assert "open" in res_after['stderr']
