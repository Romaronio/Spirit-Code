from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0052_exams_topic'),
    ]

    operations = [
        migrations.AddField(
            model_name='assignment',
            name='published',
            field=models.BooleanField(default=True),
        ),
    ]
